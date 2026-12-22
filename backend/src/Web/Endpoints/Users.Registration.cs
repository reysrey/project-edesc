using System.ComponentModel.DataAnnotations;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Infrastructure.Data;
using KaizenBoard.Infrastructure.Identity;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace KaizenBoard.Web.Endpoints;

public partial class Users
{
    public sealed record RegistrationDepartment(Guid Id, string Name);
    public sealed record RegisterEmployeeRequest(
        string? Email, string? Password, string? FullName, string? Position, string? DepartmentId);
    public sealed record AssignModeratorRequest(string? DepartmentId);

    private const string DuplicateEmail = "Эта почта уже зарегистрирована.";
    private const string InvalidDepartment = "Выберите существующее подразделение.";

    private static async Task<Ok<List<RegistrationDepartment>>> GetRegistrationDepartments(
        ApplicationDbContext db, CancellationToken cancellationToken) =>
        TypedResults.Ok(await db.Departments.AsNoTracking()
            .OrderBy(d => d.Name).ThenBy(d => d.Id)
            .Select(d => new RegistrationDepartment(d.Id, d.Name))
            .ToListAsync(cancellationToken));

    private static async Task<Results<NoContent, ValidationProblem>> RegisterEmployee(
        RegisterEmployeeRequest request, UserManager<ApplicationUser> users,
        ApplicationDbContext db, CancellationToken cancellationToken)
    {
        var email = request.Email?.Trim() ?? "";
        var fullName = request.FullName?.Trim() ?? "";
        var position = request.Position?.Trim() ?? "";
        var errors = new Dictionary<string, string[]>();
        if (email.Length is 0 or > 256 || !new EmailAddressAttribute().IsValid(email))
            errors["email"] = ["Укажите корректный адрес почты длиной до 256 символов."];
        if (string.IsNullOrWhiteSpace(request.Password))
            errors["password"] = ["Укажите пароль."];
        if (fullName.Length > 200 || fullName.Any(char.IsControl) ||
            fullName.Split(' ', StringSplitOptions.RemoveEmptyEntries).Count(part => part.Any(char.IsLetter)) < 2)
            errors["fullName"] = ["Укажите фамилию и имя, при желании отчество. Максимум 200 символов."];
        if (position.Length is 0 or > 200 || position.Any(char.IsControl))
            errors["position"] = ["Укажите должность длиной до 200 символов."];
        if (!Guid.TryParse(request.DepartmentId, out var departmentId) ||
            !await db.Departments.AnyAsync(d => d.Id == departmentId, cancellationToken))
            errors["departmentId"] = [InvalidDepartment];
        if (errors.Count > 0)
            return TypedResults.ValidationProblem(errors);

        var user = new ApplicationUser
        {
            UserName = email, Email = email, FullName = fullName,
            Position = position, DepartmentId = departmentId
        };
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            var created = await users.CreateAsync(user, request.Password!);
            if (!created.Succeeded)
                return RegistrationErrors(created, users.Options.Password);

            var assigned = await users.AddToRoleAsync(user, Roles.User);
            if (!assigned.Succeeded)
                return RegistrationErrors(assigned, users.Options.Password);

            await transaction.CommitAsync(cancellationToken);
            return TypedResults.NoContent();
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "UserNameIndex" })
        {
            // Два запроса могли одновременно пройти проверку уникальности Identity.
            return TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["email"] = [DuplicateEmail] });
        }
        catch (DbUpdateException e) when (DepartmentWasDeleted(e))
        {
            return DepartmentError();
        }
    }

    private static ValidationProblem RegistrationErrors(IdentityResult result, PasswordOptions options)
    {
        var errors = result.Errors.Select(error => error.Code switch
        {
            "DuplicateEmail" or "DuplicateUserName" => ("email", DuplicateEmail),
            "InvalidEmail" or "InvalidUserName" => ("email", "Проверьте адрес почты."),
            "PasswordTooShort" => ("password", $"Пароль должен содержать минимум {options.RequiredLength} символов."),
            "PasswordRequiresDigit" => ("password", "Добавьте в пароль цифру."),
            "PasswordRequiresLower" => ("password", "Добавьте в пароль строчную латинскую букву."),
            "PasswordRequiresUpper" => ("password", "Добавьте в пароль заглавную латинскую букву."),
            "PasswordRequiresNonAlphanumeric" => ("password", "Добавьте в пароль специальный символ."),
            "PasswordRequiresUniqueChars" => ("password", "Используйте в пароле больше разных символов."),
            _ => ("registration", "Не удалось зарегистрировать сотрудника.")
        });
        return TypedResults.ValidationProblem(errors.GroupBy(e => e.Item1)
            .ToDictionary(g => g.Key, g => g.Select(e => e.Item2).Distinct().ToArray()));
    }

    private static async Task<Results<NoContent, ValidationProblem, NotFound, Conflict>> AssignModerator(
        string id, AssignModeratorRequest request, UserManager<ApplicationUser> users,
        ApplicationDbContext db, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        // Сериализуем назначения одному сотруднику до проверки его текущей роли.
        var user = await db.Users
            .FromSql($"SELECT * FROM \"AspNetUsers\" WHERE \"Id\" = {id} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);
        if (user is null)
            return TypedResults.NotFound();
        if (await users.GetRolesAsync(user) is not [Roles.User])
            return TypedResults.Conflict();
        if (!Guid.TryParse(request.DepartmentId, out var departmentId) ||
            !await db.Departments.AnyAsync(d => d.Id == departmentId, cancellationToken))
            return DepartmentError();

        try
        {
            user.DepartmentId = departmentId;
            if (!(await users.RemoveFromRoleAsync(user, Roles.User)).Succeeded ||
                !(await users.AddToRoleAsync(user, Roles.AdminL2)).Succeeded ||
                !(await users.UpdateSecurityStampAsync(user)).Succeeded)
                return TypedResults.Conflict();

            await transaction.CommitAsync(cancellationToken);
            return TypedResults.NoContent();
        }
        catch (DbUpdateException e) when (DepartmentWasDeleted(e))
        {
            return DepartmentError();
        }
    }

    private static bool DepartmentWasDeleted(DbUpdateException e) => e.InnerException is PostgresException
        { SqlState: PostgresErrorCodes.ForeignKeyViolation, ConstraintName: "FK_AspNetUsers_Departments_DepartmentId" };

    private static ValidationProblem DepartmentError() =>
        TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["departmentId"] = [InvalidDepartment] });
}
