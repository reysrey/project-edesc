using System.ComponentModel.DataAnnotations;
using System.Text;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Infrastructure.Data;
using KaizenBoard.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Web.Infrastructure;

internal static class FirstLeader
{
    public static async Task<int> RunAsync(IServiceProvider services)
    {
        var db = services.GetRequiredService<ApplicationDbContext>();
        if (await HasLeaderAsync(db))
            return Fail("Руководитель уже существует. Новая учётная запись не создана.");

        // Кодовая страница консоли Windows может отличаться от UTF-8 входного потока.
        if (Console.IsInputRedirected)
            Console.InputEncoding = new UTF8Encoding(false, true);
        Console.Write("Рабочая почта: ");
        var email = Console.ReadLine()?.TrimStart('\uFEFF').Trim() ?? "";
        Console.Write("Фамилия и имя руководителя: ");
        var name = Console.ReadLine()?.Trim() ?? "";
        if (email.Length > 256 || !new EmailAddressAttribute().IsValid(email) ||
            name.Length > 200 || name.Any(char.IsControl) ||
            name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Count(part => part.Any(char.IsLetter)) < 2)
            return Fail("Проверьте почту и ФИО. Укажите фамилию и имя, до 200 символов.");

        var password = ReadPassword("Пароль: ");
        if (string.IsNullOrWhiteSpace(password) || password != ReadPassword("Повторите пароль: "))
            return Fail("Пароль пуст или пароли не совпадают.");

        return await CreateAsync(services, email, name, password);
    }

    internal static async Task<int> CreateAsync(IServiceProvider services, string email, string name, string password)
    {
        var db = services.GetRequiredService<ApplicationDbContext>();
        var users = services.GetRequiredService<UserManager<ApplicationUser>>();
        await using var transaction = await db.Database.BeginTransactionAsync();
        // Два администратора могут одновременно начать настройку одной установки.
        // Блокировку берём лишь после ввода, затем повторно проверяем назначение.
        await db.Roles.FromSql($"SELECT * FROM \"AspNetRoles\" WHERE \"Name\" = {Roles.AdminL1} FOR UPDATE")
            .SingleAsync();
        if (await HasLeaderAsync(db))
            return Fail("Руководитель уже создан другим администратором.");

        var leader = new ApplicationUser
        {
            Email = email, UserName = email, FullName = name, Position = "Руководитель"
        };
        var created = await users.CreateAsync(leader, password);
        if (!created.Succeeded)
            return Fail("Не удалось создать руководителя. Проверьте уникальность почты и требования к паролю.");
        if (!(await users.AddToRoleAsync(leader, Roles.AdminL1)).Succeeded)
            return Fail("Не удалось назначить роль руководителя. Создание отменено.");

        await transaction.CommitAsync();
        Console.WriteLine("Руководитель создан. Запустите сервис, войдите и добавьте подразделения.");
        return 0;
    }

    private static Task<bool> HasLeaderAsync(ApplicationDbContext db) =>
        db.UserRoles.AnyAsync(ur => db.Roles.Any(r => r.Id == ur.RoleId && r.Name == Roles.AdminL1));

    private static int Fail(string message)
    {
        Console.Error.WriteLine(message);
        return 1;
    }

    private static string ReadPassword(string prompt)
    {
        Console.Write(prompt);
        if (Console.IsInputRedirected)
            return Console.ReadLine() ?? "";

        var password = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                return password.ToString();
            }
            if (key.Key == ConsoleKey.Backspace && password.Length > 0)
                password.Length--;
            else if (!char.IsControl(key.KeyChar))
                password.Append(key.KeyChar);
        }
    }
}
