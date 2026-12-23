using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Infrastructure.Data;
using KaizenBoard.Infrastructure.Identity;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Web.Endpoints;

using ChangeResult = Results<NoContent, ValidationProblem, NotFound, Conflict, ForbidHttpResult>;

public partial class Users
{
    public sealed record AssignModeratorRequest(string? DepartmentId, string? Version = null);
    public sealed record EmployeeProfileRequest(string? Position, string? DepartmentId, string? Version);
    public sealed record EmployeeAccessRequest(bool? IsBlocked, string? Version);

    private const string InvalidPosition = "Укажите должность длиной до 200 символов.";

    private static bool ValidPosition(string position) =>
        position.Length is > 0 and <= 200 && !position.Any(char.IsControl);

    // Удаление подразделения обнуляет внешний ключ без смены ConcurrencyStamp.
    private static string EmployeeVersion(string? stamp, Guid? departmentId) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{stamp}|{departmentId}")));

    private sealed record EmployeeContext(string Id, ClaimsPrincipal Principal, UserManager<ApplicationUser> Users,
        ApplicationDbContext Db, CancellationToken CancellationToken);

    private enum Change { Promote, Demote, Profile, Access }

    private static Task<ChangeResult> AssignModerator([AsParameters] EmployeeContext context, AssignModeratorRequest request) =>
        ChangeEmployee(context, Change.Promote, request.Version, request.DepartmentId);

    private static Task<ChangeResult> RemoveModerator([AsParameters] EmployeeContext context, string? version) =>
        ChangeEmployee(context, Change.Demote, version);

    private static Task<ChangeResult> UpdateEmployeeProfile([AsParameters] EmployeeContext context, EmployeeProfileRequest request) =>
        ChangeEmployee(context, Change.Profile, request.Version, request.DepartmentId, request.Position?.Trim());

    private static Task<ChangeResult> SetEmployeeAccess([AsParameters] EmployeeContext context, EmployeeAccessRequest request) =>
        ChangeEmployee(context, Change.Access, request.Version, isBlocked: request.IsBlocked);

    private static async Task<ChangeResult> ChangeEmployee(EmployeeContext context, Change change, string? version,
        string? department = null, string? position = null, bool? isBlocked = null)
    {
        var (id, principal, users, db, cancellationToken) = context;
        if (id == users.GetUserId(principal))
            return TypedResults.Forbid();

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        // Роль и версию проверяем после получения блокировки на запись сотрудника.
        var user = await db.Users
            .FromSql($"SELECT * FROM \"AspNetUsers\" WHERE \"Id\" = {id} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);
        if (user is null)
            return TypedResults.NotFound();
        var roles = await users.GetRolesAsync(user);
        if (roles.Contains(Roles.AdminL1))
            return TypedResults.Forbid();
        // У старых учётных записей роль User появляется при первой загрузке /me.
        // Руководитель должен иметь возможность заблокировать их ещё до входа.
        if (roles is not [Roles.User] and not [Roles.AdminL2] && !(roles.Count == 0 && change == Change.Access))
            return TypedResults.Conflict();

        // Старые клиенты назначали модератора без версии.
        if (change != Change.Promote || version is not null)
        {
            if (string.IsNullOrWhiteSpace(version))
                return FieldError("version", "Обновите список пользователей.");
            if (version != EmployeeVersion(user.ConcurrencyStamp, user.DepartmentId))
                return TypedResults.Conflict();
        }

        if ((change == Change.Promote && roles[0] != Roles.User) ||
            (change == Change.Demote && roles[0] != Roles.AdminL2) ||
            (user.IsBlocked && change is Change.Promote or Change.Profile))
            return TypedResults.Conflict();

        var previousDepartment = user.DepartmentId;
        if (change is Change.Profile or Change.Promote)
        {
            if (!Guid.TryParse(department, out var departmentId) ||
                !await db.Departments.AnyAsync(d => d.Id == departmentId, cancellationToken))
                return DepartmentError();
            user.DepartmentId = departmentId;
        }
        if (change == Change.Profile)
        {
            if (position is null || !ValidPosition(position))
                return FieldError("position", InvalidPosition);
            user.Position = position;
        }
        if (change == Change.Access)
        {
            if (isBlocked is null)
                return FieldError("isBlocked", "Укажите состояние доступа.");
            if (user.IsBlocked == isBlocked.Value)
                return TypedResults.Conflict();
            user.IsBlocked = isBlocked.Value;
        }

        try
        {
            if (change is Change.Promote or Change.Demote)
            {
                var target = change == Change.Promote ? Roles.AdminL2 : Roles.User;
                if (!(await users.RemoveFromRoleAsync(user, roles[0])).Succeeded ||
                    !(await users.AddToRoleAsync(user, target)).Succeeded)
                    return TypedResults.Conflict();
            }
            var result = change == Change.Profile && previousDepartment == user.DepartmentId
                ? await users.UpdateAsync(user)
                : await users.UpdateSecurityStampAsync(user);
            if (!result.Succeeded)
                return TypedResults.Conflict();

            await transaction.CommitAsync(cancellationToken);
            return TypedResults.NoContent();
        }
        catch (DbUpdateException e) when (DepartmentWasDeleted(e))
        {
            return DepartmentError();
        }
    }

    private static ValidationProblem FieldError(string field, string message) =>
        TypedResults.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] });
}
