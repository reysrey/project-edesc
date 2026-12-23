using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using KaizenBoard.Application.Common.Models;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using KaizenBoard.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace KaizenBoard.Application.FunctionalTests;

public class EmployeeManagementTests : TestBase
{
    private const string Users = "/api/Users";
    private const string Password = "EmployeeFixture1!";
    private const string Leader = "leader@example.test";
    private const string Employee = "employee@example.test";
    private const string Moderator = "moderator@example.test";

    [Test]
    public async Task Only_leaders_can_manage_accounts_and_no_leader_is_a_valid_target()
    {
        using var leader = await SetupAccounts();
        using var visitor = FunctionalTestSetup.CreateClient();
        using var employee = await Login(Employee);
        using var moderator = await Login(Moderator);
        var target = await Find(leader, Employee);
        await CheckDenied(visitor, target, HttpStatusCode.Unauthorized);
        await CheckDenied(employee, target, HttpStatusCode.Forbidden);
        await CheckDenied(moderator, target, HttpStatusCode.Forbidden);
        await CheckDenied(leader, await Find(leader, Leader), HttpStatusCode.Forbidden);
        const string second = "second@example.test";
        await TestApp.RunAsUserAsync(second, Password, [Roles.AdminL1]);
        await CheckDenied(leader, await Find(leader, second), HttpStatusCode.Forbidden);
        (await leader.PutAsJsonAsync($"{Users}/missing/access", new { isBlocked = true, target.Version }))
            .StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Find(leader, Employee)).Version.ShouldBe(target.Version);
    }

    [Test]
    public async Task Profile_requires_current_department_and_version_and_parallel_edits_cannot_overwrite()
    {
        using var leader = await SetupAccounts();
        using var employee = await Login(Employee);
        var entry = await Find(leader, Employee);
        var path = $"{Users}/{entry.Id}/profile";
        var profile = new { position = "  Мастер  ", entry.DepartmentId, entry.Version, role = Roles.AdminL1 };
        (await leader.PutAsJsonAsync(path, profile with { position = "  " })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.PutAsJsonAsync(path, profile with { DepartmentId = Guid.NewGuid() }))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.PutAsJsonAsync(path, new { profile.position, entry.DepartmentId })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.PutAsJsonAsync($"{Users}/{entry.Id}/access", new { entry.Version })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await Find(leader, Employee)).Version.ShouldBe(entry.Version);
        var changes = await Task.WhenAll(leader.PutAsJsonAsync(path, profile), leader.PutAsJsonAsync(path, profile));
        changes.Select(r => r.StatusCode).ShouldBe([HttpStatusCode.NoContent, HttpStatusCode.Conflict], ignoreOrder: true);
        var updated = await Find(leader, Employee);
        updated.Roles.ShouldBe([Roles.User]);
        updated.Position.ShouldBe("Мастер");
        updated.Version.ShouldNotBe(entry.Version);
        (await employee.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await leader.PutAsJsonAsync($"{Users}/{entry.Id}/moderator", profile)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Test]
    public async Task Transferring_and_demoting_a_moderator_revokes_existing_sessions_and_keeps_the_new_department()
    {
        using var leader = await SetupAccounts();
        using var moderator = await Login(Moderator);
        using var employee = await Login(Employee);
        var entry = await Find(leader, Moderator);
        var departmentId = await DepartmentId("Сборка");
        var path = $"{Users}/{entry.Id}";
        var first = await Submit(employee, entry.DepartmentId!.Value);
        var second = await Submit(employee, departmentId);
        var profile = new { position = "Мастер", departmentId, entry.Version };
        (await leader.PutAsJsonAsync(path + "/profile", profile)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await moderator.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        using var transferred = await Login(Moderator);
        (await transferred.GetAsync($"/api/Suggestions/{first}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await transferred.GetAsync($"/api/Suggestions/{second}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        var updated = await Find(leader, Moderator);
        updated.DepartmentId.ShouldBe(departmentId);
        updated.Roles.ShouldBe([Roles.AdminL2]);
        (await leader.DeleteAsync(path + "/moderator")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.DeleteAsync(path + "/moderator?version=" + entry.Version)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.DeleteAsync(path + "/moderator?version=" + updated.Version)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await transferred.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        using var demoted = await Login(Moderator);
        var after = await Find(leader, Moderator);
        after.DepartmentId.ShouldBe(departmentId);
        after.Roles.ShouldBe([Roles.User]);
        (await demoted.PostAsJsonAsync($"/api/Suggestions/{second}/return", new { reason = "Уточнить" }))
            .StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    [Test]
    public async Task Blocking_stops_login_and_sessions_and_unblocking_never_reactivates_old_credentials()
    {
        using var leader = await SetupAccounts();
        using var cookie = await Login(Employee);
        using var visitor = FunctionalTestSetup.CreateClient();
        var entry = await Find(leader, Employee);
        var path = $"{Users}/{entry.Id}";
        var idea = await Submit(cookie, entry.DepartmentId!.Value);
        var credentials = new { email = Employee, password = Password };
        var response = await visitor.PostAsJsonAsync(Users + "/login", credentials);
        var tokens = await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<JsonElement>();
        using var bearer = FunctionalTestSetup.CreateClient();
        bearer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.GetProperty("accessToken").GetString());
        var refresh = new { refreshToken = tokens.GetProperty("refreshToken").GetString() };
        var request = new { isBlocked = true, entry.Version };
        (await leader.PutAsJsonAsync(path + "/access", request)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var blocked = await Find(leader, Employee);
        blocked.IsBlocked.ShouldBeTrue();
        (await visitor.PostAsJsonAsync(Users + "/login", credentials)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await visitor.PostAsJsonAsync(Users + "/login?useCookies=true", credentials)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await visitor.PostAsJsonAsync(Users + "/refresh", refresh)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await bearer.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await cookie.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var update = new { blocked.Version, blocked.DepartmentId, position = "Мастер" };
        (await leader.PutAsJsonAsync(path + "/moderator", update)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.PutAsJsonAsync(path + "/profile", update)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.PutAsJsonAsync(path + "/access", request with { isBlocked = false })).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.PutAsJsonAsync(path + "/access", new { isBlocked = false, blocked.Version }))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await cookie.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await bearer.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await visitor.PostAsJsonAsync(Users + "/refresh", refresh)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        using var restored = await Login(Employee);
        var card = await restored.GetFromJsonAsync<JsonElement>($"/api/Suggestions/{idea}");
        card.GetProperty("isMine").GetBoolean().ShouldBeTrue();
        card.GetProperty("history").GetArrayLength().ShouldBe(1);
    }

    [Test]
    public async Task Legacy_account_can_be_blocked_before_its_first_profile_load_without_assigning_any_role()
    {
        using var leader = await SetupAccounts();
        const string legacy = "legacy@example.test";
        await TestApp.RunAsUserAsync(legacy, Password, []);
        var entry = await Find(leader, legacy);
        entry.Roles.ShouldBeEmpty();
        var path = $"{Users}/{entry.Id}";
        var profile = new { entry.Version, position = "Мастер", departmentId = (await Find(leader, Employee)).DepartmentId };
        (await leader.PutAsJsonAsync(path + "/profile", profile)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.PutAsJsonAsync(path + "/moderator", profile)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.DeleteAsync(path + "/moderator?version=" + entry.Version)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await leader.PutAsJsonAsync(path + "/access", new { isBlocked = true, entry.Version })).EnsureSuccessStatusCode();
        var blocked = await Find(leader, legacy);
        blocked.Roles.ShouldBeEmpty();
        blocked.IsBlocked.ShouldBeTrue();
        using var visitor = FunctionalTestSetup.CreateClient();
        var credentials = new { email = legacy, password = Password };
        (await visitor.PostAsJsonAsync(Users + "/login", credentials)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await leader.PutAsJsonAsync(path + "/access", new { isBlocked = false, blocked.Version })).EnsureSuccessStatusCode();
        (await Find(leader, legacy)).Roles.ShouldBeEmpty();
        using var restored = await Login(legacy);
        (await restored.GetAsync(Users + "/me")).EnsureSuccessStatusCode();
        (await Find(leader, legacy)).Roles.ShouldBe([Roles.User]);
    }

    [Test]
    public async Task Manual_block_is_independent_from_identity_lockout_and_allows_demotion()
    {
        using var leader = await SetupAccounts();
        using (var scope = FunctionalTestSetup.ScopeFactory.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            var account = (await users.FindByEmailAsync(Moderator))!;
            (await users.SetLockoutEndDateAsync(account, DateTimeOffset.UtcNow.AddMinutes(5))).Succeeded.ShouldBeTrue();
        }
        var entry = await Find(leader, Moderator);
        entry.IsBlocked.ShouldBeFalse();
        var path = $"{Users}/{entry.Id}";
        (await leader.PutAsJsonAsync(path + "/access", new { isBlocked = true, entry.Version })).EnsureSuccessStatusCode();
        var blocked = await Find(leader, Moderator);
        (await leader.DeleteAsync(path + "/moderator?version=" + blocked.Version)).EnsureSuccessStatusCode();
        var demoted = await Find(leader, Moderator);
        demoted.IsBlocked.ShouldBeTrue();
        demoted.Roles.ShouldBe([Roles.User]);
        (await leader.PutAsJsonAsync(path + "/access", new { isBlocked = false, demoted.Version })).EnsureSuccessStatusCode();
        using var visitor = FunctionalTestSetup.CreateClient();
        var credentials = new { email = Moderator, password = Password };
        (await visitor.PostAsJsonAsync(Users + "/login", credentials)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    private static async Task CheckDenied(HttpClient client, Entry entry, HttpStatusCode status)
    {
        var path = $"{Users}/{entry.Id}";
        var body = new { entry.Version, entry.DepartmentId, position = "Мастер", isBlocked = true };
        (await client.PutAsJsonAsync(path + "/profile", body)).StatusCode.ShouldBe(status);
        (await client.PutAsJsonAsync(path + "/access", body)).StatusCode.ShouldBe(status);
        (await client.PutAsJsonAsync(path + "/moderator", body)).StatusCode.ShouldBe(status);
        (await client.DeleteAsync(path + "/moderator?version=" + entry.Version)).StatusCode.ShouldBe(status);
    }

    private static async Task<Guid> DepartmentId(string name)
    {
        var department = new Department { Name = name };
        await TestApp.AddAsync(department);
        return department.Id;
    }

    private static async Task<Guid> Submit(HttpClient author, Guid targetDepartmentId)
    {
        var response = await author.PostAsJsonAsync("/api/Suggestions/", new
        {
            title = "Идея", improvementObject = "Процесс", currentFlaws = "Очередь",
            proposedSolution = "Разделить потоки", targetDepartmentId
        });
        var id = await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Guid>();
        (await author.PostAsync($"/api/Suggestions/{id}/submit", null)).EnsureSuccessStatusCode();
        return id;
    }

    private static async Task<HttpClient> SetupAccounts()
    {
        var departmentId = await DepartmentId("Склад");
        await TestApp.RunAsUserAsync(Leader, Password, [Roles.AdminL1]);
        await TestApp.RunAsUserAsync(Employee, Password, [Roles.User], departmentId);
        await TestApp.RunAsUserAsync(Moderator, Password, [Roles.AdminL2], departmentId);
        return await Login(Leader);
    }

    private static async Task<HttpClient> Login(string email)
    {
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync(Users + "/login?useSessionCookies=true", new { email, password = Password })).EnsureSuccessStatusCode();
        return client;
    }

    private static async Task<Entry> Find(HttpClient leader, string email) =>
        (await leader.GetFromJsonAsync<PagedResult<Entry>>(Users + "/directory?search=" + email))!.Items.Single();

    private sealed record Entry(string Id, string Position, Guid? DepartmentId, string[] Roles, bool IsBlocked, string Version);
}
