using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using KaizenBoard.Domain.Enums;
using KaizenBoard.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;

namespace KaizenBoard.Application.FunctionalTests;

public class SuggestionExportTests : TestBase
{
    private const string Url = "/api/Suggestions/export";

    [Test]
    public async Task Only_leaders_can_request_known_columns_for_up_to_100_distinct_ideas()
    {
        var id = Guid.NewGuid();
        var body = new { ids = new[] { id }, fields = new[] { "authorName" } };
        using var guest = FunctionalTestSetup.CreateClient();
        (await guest.PostAsJsonAsync(Url, body)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        foreach (var role in new[] { Roles.User, Roles.AdminL2 })
        {
            using var client = await Login(role);
            (await client.PostAsJsonAsync(Url, body)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        }

        using var leader = await Login(Roles.AdminL1);
        foreach (var ids in new[] { Array.Empty<Guid>(), new[] { Guid.Empty }, new[] { id, id },
                     Enumerable.Range(0, 101).Select(_ => Guid.NewGuid()).ToArray() })
            (await leader.PostAsJsonAsync(Url, new { ids, body.fields })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        foreach (var fields in new[] { Array.Empty<string>(), new[] { "authorName", "authorName" },
                     new[] { "implementationCost" }, new[] { "actualResult" }, new[] { "history", "createdBy" } })
            (await leader.PostAsJsonAsync(Url, new { body.ids, fields })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var response = await leader.PostAsJsonAsync(Url, new
        {
            ids = Enumerable.Range(0, 100).Select(_ => Guid.NewGuid()).ToArray(), body.fields
        });
        response.EnsureSuccessStatusCode();
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetArrayLength().ShouldBe(0);
    }

    [Test]
    public async Task Export_preserves_visibility_anonymity_full_text_and_ordered_history_without_extra_fields()
    {
        using var leader = await Login(Roles.AdminL1);
        var leaderId = TestApp.GetUserId()!;
        var department = new Department { Name = "Сборка" };
        await TestApp.AddAsync(department);
        var ownDraft = new Suggestion { TargetDepartmentId = department.Id, Title = "План" };
        await TestApp.AddAsync(ownDraft);
        var workerId = await TestApp.RunAsUserAsync("worker@example.test", "TestPass1!", [Roles.User]);
        var hidden = new Suggestion { TargetDepartmentId = department.Id, Title = "Чужой черновик" };
        var anonymous = new Suggestion
        {
            TargetDepartmentId = department.Id, Title = "Станок", IsAnonymous = true,
            Status = SuggestionStatus.Submitted, HasEconomicEffect = true, EconomicEffectAmount = 100
        };
        var idea = new Suggestion
        {
            TargetDepartmentId = department.Id, Title = "Освещение", Status = SuggestionStatus.Implemented,
            CurrentFlaws = new string('Я', 320), ProposedSolution = "Новые лампы", ImprovementObject = "Цех",
            ExpectedResultBefore = "Тускло", ExpectedResultAfter = "Светло",
            HasEconomicEffect = true, EconomicEffectAmount = 0, ImplementationCost = 128
        };
        var start = DateTimeOffset.UtcNow;
        idea.Activity.Add(new SuggestionActivity
        {
            FromStatus = SuggestionStatus.Submitted, ToStatus = SuggestionStatus.ReturnedByManager,
            OccurredAt = start.AddDays(1), ActorId = leaderId, Note = "Уточнить число ламп"
        });
        idea.Activity.Add(new SuggestionActivity
        {
            FromStatus = SuggestionStatus.Draft, ToStatus = SuggestionStatus.Submitted,
            OccurredAt = start, ActorId = workerId
        });
        idea.Supports.Add(new SuggestionSupport { UserId = leaderId });
        using (var scope = FunctionalTestSetup.ScopeFactory.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var worker = await db.Users.FindAsync(workerId);
            worker!.FullName = "Автор примера";
            db.Suggestions.AddRange(idea, anonymous, hidden);
            await db.SaveChangesAsync();
        }

        var ids = new[] { anonymous.Id, hidden.Id, idea.Id, ownDraft.Id };
        var response = await leader.PostAsJsonAsync(Url, new
        {
            ids,
            fields = new[] { "authorName", "departmentName", "improvementObject", "currentFlaws", "proposedSolution",
                "expectedEffect", "commissionNote", "economicEffectAmount", "history", "supportCount" }
        });
        response.EnsureSuccessStatusCode();
        var rows = await response.Content.ReadFromJsonAsync<JsonElement>();
        rows.GetArrayLength().ShouldBe(3);
        rows[0].GetProperty("id").GetGuid().ShouldBe(anonymous.Id);
        rows[0].GetProperty("authorName").GetString().ShouldBe("Анонимно");
        rows[0].GetProperty("economicEffectAmount").ValueKind.ShouldBe(JsonValueKind.Null);
        rows[0].GetProperty("history").GetArrayLength().ShouldBe(0);
        var row = rows[1];
        row.GetProperty("id").GetGuid().ShouldBe(idea.Id);
        row.GetProperty("authorName").GetString().ShouldBe("Автор примера");
        row.GetProperty("departmentName").GetString().ShouldBe(department.Name);
        row.GetProperty("improvementObject").GetString().ShouldBe(idea.ImprovementObject);
        row.GetProperty("currentFlaws").GetString().ShouldBe(idea.CurrentFlaws);
        row.GetProperty("proposedSolution").GetString().ShouldBe(idea.ProposedSolution);
        row.GetProperty("expectedResultBefore").GetString().ShouldBe(idea.ExpectedResultBefore);
        row.GetProperty("expectedResultAfter").GetString().ShouldBe(idea.ExpectedResultAfter);
        row.GetProperty("commissionNote").GetString().ShouldBe("Уточнить число ламп");
        row.GetProperty("economicEffectAmount").GetDecimal().ShouldBe(0);
        row.GetProperty("supportCount").GetInt32().ShouldBe(1);
        var history = row.GetProperty("history");
        history.GetArrayLength().ShouldBe(2);
        history[0].GetProperty("fromStatus").GetString().ShouldBe("Draft");
        history[1].GetProperty("toStatus").GetString().ShouldBe("ReturnedByManager");
        history[1].GetProperty("note").GetString().ShouldBe("Уточнить число ламп");
        rows[2].GetProperty("id").GetGuid().ShouldBe(ownDraft.Id);
        rows[2].GetProperty("authorName").ValueKind.ShouldBe(JsonValueKind.Null);
        foreach (var value in new[] { hidden.Id.ToString(), workerId, leaderId, "@example.test",
                     "actorId", "createdBy", "implementationCost", "actualResult" })
            rows.GetRawText().ShouldNotContain(value);

        var limited = await leader.PostAsJsonAsync(Url, new { ids, fields = new[] { "supportCount" } });
        limited.EnsureSuccessStatusCode();
        var counts = await limited.Content.ReadFromJsonAsync<JsonElement>();
        counts.GetArrayLength().ShouldBe(3);
        foreach (var item in counts.EnumerateArray())
            item.EnumerateObject().Select(p => p.Name).ShouldBe(new[] { "id", "supportCount" });
    }

    private static async Task<HttpClient> Login(string role)
    {
        var email = $"{role}@example.test";
        const string password = "TestPass1!";
        await TestApp.RunAsUserAsync(email, password, [role]);
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync("/api/Users/login?useCookies=true", new { email, password }))
            .EnsureSuccessStatusCode();
        return client;
    }
}
