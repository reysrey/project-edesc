using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using KaizenBoard.Application.Common.Models;
using KaizenBoard.Domain.Constants;

namespace KaizenBoard.Application.FunctionalTests;

public class EmployeeRegistrationTests : TestBase
{
    private const string Users = "/api/Users";
    private const string Registration = Users + "/register";
    private const string Choices = Users + "/registration-departments";
    private const string Password = "RegistrationFixture1!";
    private const string Email = "new@example.test";
    private const string LeaderEmail = "leader@example.test";

    [Test]
    public async Task Registration_requires_a_complete_profile_and_a_current_department()
    {
        await CreateAccounts();
        using var visitor = FunctionalTestSetup.CreateClient();
        using var leader = await Login(LeaderEmail);
        (await visitor.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var id = await AddDepartment(leader, "Производство");
        var choices = await visitor.GetFromJsonAsync<JsonElement[]>(Choices);
        var item = choices!.Single(d => d.GetProperty("id").GetGuid() == id);
        item.EnumerateObject().Select(p => p.Name).ShouldBe(new[] { "id", "name" }, ignoreOrder: true);
        item.GetProperty("name").GetString().ShouldBe("Производство");

        var valid = new { email = Email, password = Password, fullName = "Иванов Иван", position = "Мастер", departmentId = id };
        object[] invalid =
        [
            new { email = Email, password = Password },
            valid with { fullName = "   " }, valid with { fullName = "Иванов" },
            valid with { position = "   " }, valid with { position = new string('x', 201) },
            valid with { password = "weak" }, valid with { departmentId = Guid.Empty },
            valid with { departmentId = Guid.NewGuid() }
        ];
        foreach (var input in invalid)
            (await visitor.PostAsJsonAsync(Registration, input)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        (await leader.DeleteAsync($"/api/Departments/{id}")).EnsureSuccessStatusCode();
        (await visitor.PostAsJsonAsync(Registration, valid)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await FindEmployee(leader)).Items.ShouldBeEmpty();
        var replacement = await AddDepartment(leader, "Новый цех");
        (await visitor.PostAsJsonAsync(Registration, valid with { departmentId = replacement })).EnsureSuccessStatusCode();
        (await FindEmployee(leader)).TotalCount.ShouldBe(1);
    }

    [Test]
    public async Task Only_a_leader_can_promote_an_employee_and_old_sessions_must_reauthenticate()
    {
        await CreateAccounts();
        using var visitor = FunctionalTestSetup.CreateClient();
        using var leader = await Login(LeaderEmail);
        var home = await AddDepartment(leader, "Склад");
        var assigned = await AddDepartment(leader, "Сборка");
        await TestApp.RunAsUserAsync("other@example.test", Password, [Roles.AdminL2], assigned);
        using var otherModerator = await Login("other@example.test");
        var registration = new
        {
            email = Email, password = Password, fullName = "  Иванов Иван Петрович  ",
            position = "  Мастер  ", departmentId = home, role = Roles.AdminL1, roles = new[] { Roles.AdminL2 }
        };
        (await visitor.PostAsJsonAsync(Registration, registration)).EnsureSuccessStatusCode();
        var entry = (await FindEmployee(leader)).Items.Single();
        entry.Roles.ShouldBe([Roles.User]);
        entry.FullName.ShouldBe("Иванов Иван Петрович");
        entry.Position.ShouldBe("Мастер");
        entry.DepartmentId.ShouldBe(home);

        using var employee = await Login(Email);
        var before = await employee.GetFromJsonAsync<Profile>(Users + "/me");
        before!.FullName.ShouldBe(entry.FullName);
        before.Position.ShouldBe(entry.Position);
        var bearerLogin = await visitor.PostAsJsonAsync(Users + "/login", new { email = Email, password = Password });
        var token = await bearerLogin.Content.ReadFromJsonAsync<JsonElement>();
        using var bearer = FunctionalTestSetup.CreateClient();
        bearer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.GetProperty("accessToken").GetString());
        (await bearer.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await employee.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await bearer.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.OK);
        var crossDepartment = await Submit(employee, assigned);
        var card = await leader.GetFromJsonAsync<JsonElement>($"/api/Suggestions/{crossDepartment}");
        card.GetProperty("authorName").GetString().ShouldBe(entry.FullName);
        card.GetProperty("targetDepartmentId").GetGuid().ShouldBe(assigned);
        var search = await leader.GetFromJsonAsync<JsonElement>("/api/Suggestions/search?scope=all");
        search.GetProperty("items")[0].GetProperty("authorName").GetString().ShouldBe(entry.FullName);

        var route = $"{Users}/{entry.Id}/moderator";
        var payload = new { departmentId = assigned, role = Roles.AdminL1 };
        (await visitor.PutAsJsonAsync(route, payload)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await employee.PutAsJsonAsync(route, payload)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await otherModerator.PutAsJsonAsync(route, payload)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await leader.PutAsJsonAsync(route, new { departmentId = Guid.NewGuid() })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.PutAsJsonAsync(route, payload)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await leader.PutAsJsonAsync(route, new { departmentId = home })).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await employee.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await bearer.GetAsync(Users + "/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await employee.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await bearer.GetAsync("/api/Departments/")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var refresh = new { refreshToken = token.GetProperty("refreshToken").GetString() };
        (await visitor.PostAsJsonAsync(Users + "/refresh", refresh)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        using var moderator = await Login(Email);
        var after = await moderator.GetFromJsonAsync<Profile>(Users + "/me");
        after!.Roles.ShouldBe([Roles.AdminL2]);
        after.DepartmentId.ShouldBe(assigned);
        (await otherModerator.GetFromJsonAsync<Profile>(Users + "/me"))!.DepartmentId.ShouldBe(assigned);
        using var author = await Login("author@example.test");
        var local = await Submit(author, assigned);
        var foreign = await Submit(author, home);
        var reason = new { reason = "Уточните описание" };
        (await moderator.PostAsJsonAsync($"/api/Suggestions/{foreign}/return", reason)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await moderator.PostAsJsonAsync($"/api/Suggestions/{local}/return", reason)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    private static async Task CreateAccounts()
    {
        // Respawn clears the seeded roles between tests.
        await TestApp.RunAsUserAsync(LeaderEmail, Password, [Roles.AdminL1]);
        await TestApp.RunAsUserAsync("author@example.test", Password, [Roles.User]);
    }

    private static async Task<HttpClient> Login(string email)
    {
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync(Users + "/login?useSessionCookies=true", new { email, password = Password }))
            .EnsureSuccessStatusCode();
        return client;
    }

    private static async Task<PagedResult<Profile>> FindEmployee(HttpClient leader) =>
        (await leader.GetFromJsonAsync<PagedResult<Profile>>(Users + "/directory?search=" + Email))!;

    private static async Task<Guid> AddDepartment(HttpClient leader, string name)
    {
        var response = await leader.PostAsJsonAsync("/api/Departments/", new { name });
        return await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Guid>();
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

    private sealed record Profile(string Id, string FullName, string Position, Guid? DepartmentId, string[] Roles);
}
