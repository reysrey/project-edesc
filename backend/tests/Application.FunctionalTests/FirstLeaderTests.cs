using KaizenBoard.Domain.Constants;
using KaizenBoard.Infrastructure.Data;
using KaizenBoard.Infrastructure.Identity;
using KaizenBoard.Web.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace KaizenBoard.Application.FunctionalTests;

public class FirstLeaderTests : TestBase
{
    private const string Password = "FirstLeaderTest1!";

    [Test]
    public async Task Initial_setup_creates_only_one_leader_even_with_concurrent_commands()
    {
        await using var scope = FunctionalTestSetup.ScopeFactory.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ApplicationDbContextInitialiser>().SeedAsync(false);
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        (await db.Departments.AnyAsync()).ShouldBeFalse();
        (await Create("first@example.test", "weak")).ShouldBe(1);
        (await db.Users.AnyAsync()).ShouldBeFalse();

        var attempts = await Task.WhenAll(Create("first@example.test"), Create("second@example.test"));
        attempts.Order().ShouldBe(new[] { 0, 1 });
        (await Create("third@example.test")).ShouldBe(1);
        var leader = await db.Users.SingleAsync();
        (await users.IsInRoleAsync(leader, Roles.AdminL1)).ShouldBeTrue();
        (await users.CheckPasswordAsync(leader, Password)).ShouldBeTrue();
        leader.DepartmentId.ShouldBeNull();
    }

    [Test]
    public async Task Setup_never_promotes_an_existing_employee()
    {
        const string email = "employee@example.test";
        await TestApp.RunAsUserAsync(email, Password, [Roles.User]);
        await using var scope = FunctionalTestSetup.ScopeFactory.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ApplicationDbContextInitialiser>().SeedAsync(false);
        (await Create(email)).ShouldBe(1);
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var employee = await users.Users.SingleAsync();
        (await users.GetRolesAsync(employee)).ShouldBe(new[] { Roles.User });
    }

    private static async Task<int> Create(string email, string password = Password)
    {
        await using var scope = FunctionalTestSetup.ScopeFactory.CreateAsyncScope();
        return await FirstLeader.CreateAsync(scope.ServiceProvider, email, "Петров Иван", password);
    }
}
