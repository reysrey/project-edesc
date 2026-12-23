using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using KaizenBoard.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;
using static KaizenBoard.Domain.Enums.SuggestionStatus;
using Status = KaizenBoard.Domain.Enums.SuggestionStatus;

namespace KaizenBoard.Application.FunctionalTests;

public class AnalyticsTests : TestBase
{
    private const string Url = "/api/Analytics";
    private static readonly DateTimeOffset Start = new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero);

    [Test]
    public async Task Only_a_leader_can_read_analytics_and_invalid_filters_are_rejected()
    {
        using var guest = FunctionalTestSetup.CreateClient();
        (await guest.GetAsync(Url)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        foreach (var role in new[] { Roles.User, Roles.AdminL2 })
        {
            using var other = await Login(role);
            (await other.GetAsync(Url)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        }

        using var leader = await Login();
        foreach (var query in new[] { "from=2025-02-29", "to=01/05/2025", "from=2025-05-01&to=2025-04-30",
                     "implementedPage=0", "implementedPage=-1", "implementedPage=NaN", "departmentId=invalid" })
            (await leader.GetAsync($"{Url}?{query}")).StatusCode.ShouldBe(HttpStatusCode.BadRequest, query);

        var empty = await leader.GetFromJsonAsync<JsonElement>(Url);
        empty.GetProperty("total").GetInt32().ShouldBe(0);
        foreach (var key in new[] { "byStatus", "byDepartment", "recent", "implementedItems" })
            empty.GetProperty(key).GetArrayLength().ShouldBe(0);
        foreach (var key in new[] { "averageDecisionHours", "averageImplementationHours", "economicEffectAmount" })
            empty.GetProperty(key).ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Test]
    public async Task First_submission_defines_the_period_and_one_card_counts_once_despite_repeated_events_and_supports()
    {
        using var leader = await Login();
        var target = await DepartmentId("Сборка");
        var second = await DepartmentId("Цех");
        var supporter = await TestApp.RunAsUserAsync("worker@example.test", "TestPass1!", [Roles.User], second);
        var other = await TestApp.RunAsUserAsync("another@example.test", "TestPass1!", [Roles.User], second);
        var idea = Idea(target, Submitted, Start);
        idea.IsAnonymous = true;
        idea.StatusDeadlineAt = DateTime.UtcNow.AddHours(-1);
        AddEvent(idea, Submitted, ReturnedByManager, Start.AddHours(1));
        AddEvent(idea, ReturnedByManager, Submitted, Start.AddDays(1));
        AddEvent(idea, Submitted, InCommission, Start.AddDays(2));
        AddEvent(idea, InCommission, RevisionRequired, Start.AddDays(3));
        AddEvent(idea, RevisionRequired, Submitted, Start.AddDays(4));
        idea.Supports.Add(new SuggestionSupport { UserId = supporter });
        idea.Supports.Add(new SuggestionSupport { UserId = other });
        var legacy = Idea(target, Submitted, null);
        AddEvent(legacy, ReturnedByManager, Submitted, Start);
        var draft = Idea(target, Draft, null);
        draft.Title = "Hidden draft";
        await Save(idea, legacy, draft, Idea(target, InCommission, Start.AddDays(1).AddMilliseconds(-1)),
            Idea(target, Submitted, Start.AddDays(1)), Idea(second, Submitted, Start), Idea(second, Submitted, null));

        var period = await leader.GetFromJsonAsync<JsonElement>(
            $"{Url}?departmentId={target}&from=2025-01-01&to=2025-01-01");
        period.GetProperty("total").GetInt32().ShouldBe(2);
        period.GetProperty("unknownSubmissionDateCount").GetInt32().ShouldBe(1);
        period.GetProperty("overdue").GetInt32().ShouldBe(1);
        period.GetProperty("resubmissions").GetInt32().ShouldBe(2);
        period.GetProperty("supportCount").GetInt32().ShouldBe(2);
        var department = period.GetProperty("byDepartment").EnumerateArray().Single();
        department.GetProperty("departmentName").GetString().ShouldBe("Сборка");
        department.GetProperty("supportCount").GetInt32().ShouldBe(2);
        department.GetProperty("total").GetInt32().ShouldBe(2);
        var recent = period.GetProperty("recent");
        recent[0].GetProperty("status").GetString().ShouldBe("InCommission");
        recent[1].GetProperty("submittedAt").GetDateTimeOffset().ShouldBe(Start);
        recent[1].GetProperty("id").GetGuid().ShouldBe(idea.Id);
        var all = await leader.GetFromJsonAsync<JsonElement>($"{Url}?departmentId={target}");
        all.GetProperty("total").GetInt32().ShouldBe(4);
        all.GetProperty("recent")[3].GetProperty("submittedAt").ValueKind.ShouldBe(JsonValueKind.Null);
        all.GetProperty("byStatus").EnumerateArray().Sum(x => x.GetProperty("count").GetInt32()).ShouldBe(4);
        foreach (var value in new[] { "Hidden draft", "private note", "actorId", "authorName", "createdBy", supporter, other })
            all.GetRawText().ShouldNotContain(value);
    }

    [Test]
    public async Task Averages_include_only_complete_ordered_pairs_and_report_their_sample_sizes()
    {
        using var leader = await Login();
        var first = await DepartmentId("Цех");
        var second = await DepartmentId("Склад");
        var done = Idea(first, Implemented, Start);
        AddEvent(done, InCommission, ApprovedPlanning, Start.AddHours(2));
        AddEvent(done, InImplementation, Implemented, Start.AddHours(8.5));
        done.HasEconomicEffect = true;
        done.EconomicEffectAmount = 100.25m;
        var rejected = Idea(second, Rejected, Start);
        AddEvent(rejected, InCommission, Rejected, Start.AddHours(4));
        var pending = Idea(first, InImplementation, Start);
        AddEvent(pending, InCommission, ApprovedPlanning, Start.AddHours(9));
        AddEvent(pending, InImplementation, Implemented, Start.AddHours(15));
        AddEvent(pending, Implemented, InImplementation, Start.AddHours(16));
        pending.HasEconomicEffect = true;
        pending.EconomicEffectAmount = 50;
        var invalid = Idea(first, Implemented, Start);
        AddEvent(invalid, InCommission, ApprovedPlanning, Start.AddHours(-1));
        AddEvent(invalid, InImplementation, Implemented, Start.AddHours(-2));
        invalid.EconomicEffectAmount = 500;
        var zero = Idea(first, Implemented, null);
        zero.HasEconomicEffect = true;
        zero.EconomicEffectAmount = 0;
        var overdue = Idea(second, InCommission, Start);
        overdue.StatusDeadlineAt = DateTime.UtcNow.AddHours(-2);
        await Save(done, rejected, pending, invalid, zero, overdue, Idea(first, ApprovedPlanning, Start));

        var result = await leader.GetFromJsonAsync<JsonElement>(Url);
        result.GetProperty("total").GetInt32().ShouldBe(7);
        result.GetProperty("approved").GetInt32().ShouldBe(5);
        result.GetProperty("implemented").GetInt32().ShouldBe(3);
        result.GetProperty("overdue").GetInt32().ShouldBe(1);
        result.GetProperty("decisionSampleSize").GetInt32().ShouldBe(3);
        result.GetProperty("averageDecisionHours").GetDouble().ShouldBe(5);
        result.GetProperty("implementationSampleSize").GetInt32().ShouldBe(1);
        result.GetProperty("averageImplementationHours").GetDouble().ShouldBe(6.5);
        result.GetProperty("economicEffectSampleSize").GetInt32().ShouldBe(2);
        result.GetProperty("economicEffectAmount").GetDecimal().ShouldBe(100.25m);
        result.GetProperty("byDepartment").GetArrayLength().ShouldBe(2);
    }

    [Test]
    public async Task Implemented_pages_are_stable_for_ties_and_do_not_change_totals()
    {
        using var leader = await Login();
        var target = await DepartmentId("Склад");
        await Save(Enumerable.Range(0, 11).Select(_ => Idea(target, Implemented, Start)).ToArray());
        var first = await leader.GetFromJsonAsync<JsonElement>(Url);
        var next = await leader.GetFromJsonAsync<JsonElement>($"{Url}?implementedPage=2");
        var last = await leader.GetFromJsonAsync<JsonElement>($"{Url}?implementedPage={int.MaxValue}");
        first.GetProperty("recent").GetArrayLength().ShouldBe(5);
        first.GetProperty("implementedItems").GetArrayLength().ShouldBe(10);
        next.GetProperty("implementedItems").GetArrayLength().ShouldBe(1);
        last.GetProperty("implementedItems").GetArrayLength().ShouldBe(0);
        last.GetProperty("implemented").GetInt32().ShouldBe(11);
        new[] { first, next }.SelectMany(page => page.GetProperty("implementedItems").EnumerateArray())
            .Select(i => i.GetProperty("id").GetGuid()).Distinct().Count().ShouldBe(11);
    }

    private static async Task<HttpClient> Login(string role = Roles.AdminL1)
    {
        var email = $"{role}@example.test";
        const string password = "AnalyticsTest1!";
        await TestApp.RunAsUserAsync(email, password, [role]);
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync("/api/Users/login?useCookies=true", new { email, password }))
            .EnsureSuccessStatusCode();
        return client;
    }

    private static async Task<Guid> DepartmentId(string name)
    {
        var department = new Department { Name = name };
        await TestApp.AddAsync(department);
        return department.Id;
    }

    private static Suggestion Idea(Guid department, Status status, DateTimeOffset? submitted)
    {
        var idea = new Suggestion { Title = "Свет", TargetDepartmentId = department, Status = status };
        if (submitted is { } time)
            AddEvent(idea, Draft, Submitted, time);
        return idea;
    }

    private static void AddEvent(Suggestion idea, Status from, Status to, DateTimeOffset time) =>
        idea.Activity.Add(new SuggestionActivity
        {
            FromStatus = from, ToStatus = to, OccurredAt = time, ActorId = TestApp.GetUserId()!, Note = "private note"
        });

    private static async Task Save(params Suggestion[] ideas)
    {
        using var scope = FunctionalTestSetup.ScopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        db.Suggestions.AddRange(ideas);
        await db.SaveChangesAsync();
    }
}
