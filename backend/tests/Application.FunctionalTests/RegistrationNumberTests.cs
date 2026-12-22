using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using KaizenBoard.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace KaizenBoard.Application.FunctionalTests;

public class RegistrationNumberTests : TestBase
{
    private const string Suggestions = "/api/Suggestions";
    private const string Password = "RegistrationTest1!";

    [Test]
    public async Task Legacy_numbers_are_searchable_as_displayed_and_are_preserved_on_resubmission()
    {
        var department = await DepartmentId("Сервис");
        using var author = await CreateUser("author", Roles.User, department);
        using var moderator = await CreateUser("moderator", Roles.AdminL2, department);
        var id = await Draft(author, department);
        await Receipt(await Submit(author, id, 0));
        const string original = "  №   П-0042  ";
        using (var scope = FunctionalTestSetup.ScopeFactory.CreateScope())
        {
            // Reproduce a number issued by a previous version before automatic registration.
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await db.Suggestions.Where(s => s.Id == id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(s => s.RegistrationNumber, original));
        }
        var term = Uri.EscapeDataString("№ П-0042");
        var results = await author.GetFromJsonAsync<JsonElement>($"{Suggestions}/search?scope=mine&search={term}");
        results.GetProperty("items").EnumerateArray().Single().GetProperty("id").GetGuid().ShouldBe(id);
        (await moderator.PostAsJsonAsync($"{Suggestions}/{id}/return", new { reason = "Уточнить" }))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await Receipt(await Submit(author, id, 1))).ShouldBe(original);
    }

    [Test]
    public async Task Parallel_submissions_share_one_sequence_across_departments_and_never_renumber_a_card()
    {
        var first = await DepartmentId("Сборка");
        var second = await DepartmentId("Склад");
        using var author = await CreateUser("author", Roles.User, first);
        using var colleague = await CreateUser("colleague", Roles.User, second);
        var drafts = new List<(HttpClient Client, Guid Id)>();
        for (var i = 0; i < 8; i++)
        {
            var client = i % 2 == 0 ? author : colleague;
            drafts.Add((client, await Draft(client, i % 2 == 0 ? second : first)));
        }

        var numbers = await Task.WhenAll(drafts.Select(async draft =>
            await Receipt(await Submit(draft.Client, draft.Id, 0))));
        numbers.Distinct().Count().ShouldBe(drafts.Count);
        numbers.All(number => long.TryParse(number, out var value) && value > 0).ShouldBeTrue();

        var last = await Draft(author, first);
        var attempts = await Task.WhenAll(Submit(author, last, 0), Submit(author, last, 0));
        var receipt = await Receipt(attempts.Single(r => r.StatusCode == HttpStatusCode.OK));
        attempts.Single(r => r.StatusCode != HttpStatusCode.OK).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        long.Parse(receipt).ShouldBeGreaterThan(numbers.Max(n => long.Parse(n)));
        var card = await author.GetFromJsonAsync<JsonElement>($"{Suggestions}/{last}");
        card.GetProperty("registrationNumber").GetString().ShouldBe(receipt);
        card.GetProperty("submissionCount").GetInt32().ShouldBe(1);
        card.GetProperty("history").GetArrayLength().ShouldBe(1);
    }

    [Test]
    public async Task Only_the_first_submission_registers_the_idea_and_search_respects_visibility()
    {
        var department = await DepartmentId("Производство");
        using var author = await CreateUser("author", Roles.User, department);
        using var moderator = await CreateUser("moderator", Roles.AdminL2, department);
        using var other = await CreateUser("outside", Roles.AdminL2, await DepartmentId("IT"));
        var id = await Draft(author, department);
        var path = $"{Suggestions}/{id}";
        var draft = await author.GetFromJsonAsync<JsonElement>(path);
        draft.GetProperty("registrationNumber").ValueKind.ShouldBe(JsonValueKind.Null);
        (await Submit(other, id, 0)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        var number = await Receipt(await Submit(author, id, 0));
        number.ShouldNotBe("manual");
        var list = await moderator.GetFromJsonAsync<JsonElement[]>(Suggestions);
        list!.Single().GetProperty("registrationNumber").GetString().ShouldBe(number);
        foreach (var term in new[] { number, $"№ {number}" })
        {
            var url = $"{Suggestions}/search?scope=mine&search={Uri.EscapeDataString(term)}";
            var mine = await author.GetFromJsonAsync<JsonElement>(url);
            var match = mine.GetProperty("items").EnumerateArray().Single();
            match.GetProperty("id").GetGuid().ShouldBe(id);
            match.GetProperty("registrationNumber").GetString().ShouldBe(number);
            var hidden = await other.GetFromJsonAsync<JsonElement>(
                $"{Suggestions}/search?scope=moderation&search={Uri.EscapeDataString(term)}");
            hidden.GetProperty("totalCount").GetInt32().ShouldBe(0);
        }

        (await moderator.PostAsJsonAsync(path + "/return", new { reason = "Уточнить" }))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var notices = await author.GetFromJsonAsync<JsonElement[]>("/api/Users/notifications");
        notices!.Single().GetProperty("registrationNumber").GetString().ShouldBe(number);
        // A delayed retry must not resubmit a card just returned by the moderator.
        (await Submit(author, id, 0)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await Receipt(await Submit(author, id, 1))).ShouldBe(number);
        (await moderator.PostAsJsonAsync(path + "/approve", new { regNumber = "manual" }))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await moderator.PostAsync(path + "/approve", null)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var approved = await author.GetFromJsonAsync<JsonElement>(path);
        approved.GetProperty("registrationNumber").GetString().ShouldBe(number);
        approved.GetProperty("submissionCount").GetInt32().ShouldBe(2);
    }

    private static async Task<Guid> DepartmentId(string name)
    {
        var department = new Department { Name = name };
        await TestApp.AddAsync(department);
        return department.Id;
    }

    private static async Task<HttpClient> CreateUser(string name, string role, Guid departmentId)
    {
        var email = name + "@example.test";
        await TestApp.RunAsUserAsync(email, Password, [role], departmentId);
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync("/api/Users/login?useCookies=true", new { email, password = Password }))
            .EnsureSuccessStatusCode();
        return client;
    }

    private static async Task<Guid> Draft(HttpClient client, Guid targetDepartmentId)
    {
        using var result = await client.PostAsJsonAsync(Suggestions, new
        {
            title = "Стеллаж", improvementObject = "Хранение", currentFlaws = "Мало места",
            proposedSolution = "Добавить полку", targetDepartmentId, registrationNumber = "manual"
        });
        return await result.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Guid>();
    }

    private static async Task<HttpResponseMessage> Submit(HttpClient client, Guid id, int count)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{Suggestions}/{id}/submit");
        request.Headers.Add("X-Submission-Count", count.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return await client.SendAsync(request);
    }

    private static async Task<string> Receipt(HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var result = await response.Content.ReadFromJsonAsync<JsonElement>();
        return result.GetProperty("registrationNumber").GetString()!;
    }
}
