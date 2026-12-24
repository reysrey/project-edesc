using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using EnterpriseDto = KaizenBoard.Web.Endpoints.EnterpriseSettings.EnterpriseDto;

namespace KaizenBoard.Application.FunctionalTests;

public class EnterpriseSettingsTests : TestBase
{
    private const string Route = "/api/EnterpriseSettings/";
    private const string Ideas = "/api/Suggestions/";
    // Собственные тестовые шрифты. Единственный видимый глиф — треугольник вместо A.
    private const string Ttf = "data:font/ttf;base64," +
        "AAEAAAAKAIAAAwAgT1MvMkEXQRgAAAEoAAAAYGNtYXAAdABcAAABlAAAADxnbHlmGQcEuwAAAdgAAAAYaGVhZC+GMNYAAACsAAAANmho" +
        "ZWEE7gFEAAAA5AAAACRobXR4BLoAFAAAAYgAAAAMbG9jYQAAAAwAAAHQAAAACG1heHAABQAFAAABCAAAACBuYW1lVkdTagAAAfAAAABX" +
        "cG9zdAAIACQAAAJIAAAAKAABAAAAAQAA0W8Etl8PPPUAAwPoAAAAAOdR9n8AAAAA51H2fwAUAAABuAL4AAAAAwACAAAAAAAAAAEAAAMg" +
        "/zgAAAH0ABQAFAG4AAEAAAAAAAAAAAAAAAAAAAADAAEAAAADAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwGTAZAABQAEAAAAAAAA" +
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAQQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAg" +
        "AAAB9AAAAPoAAAHMABQAAAACAAAAAwAAABQAAwABAAAAFAAEACgAAAAGAAQAAQACACAAQf//AAAAIABB////4f/BAAEAAAAAAAAAAAAA" +
        "AAAADAABABQAAAG4AvgAAgAAMxMTFNLSAvj9CAAAAAQANgABAAAAAAABAAQAAAABAAAAAAACAAcABAADAAEECQABAAgACwADAAEECQAC" +
        "AA4AE0RlbW9SZWd1bGFyAEQAZQBtAG8AUgBlAGcAdQBsAGEAcgAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAk";
    private const string Otf = "data:font/otf;base64," +
        "T1RUTwAJAIAAAwAQQ0ZGIGzZlTAAAAIUAAAATE9TLzJBF0EYAAABAAAAAGBjbWFwAHQAXAAAAbgAAAA8aGVhZC+GMOQAAACcAAAANmho" +
        "ZWEE7gFEAAAA1AAAACRobXR4BLoAFAAAAmAAAAAMbWF4cAADUAAAAAD4AAAABm5hbWVWR1NqAAABYAAAAFdwb3N0AAMAAAAAAfQAAAAg" +
        "AAEAAAABAABrGohMXw889QADA+gAAAAA51H2hgAAAADnUfaGABQAAAG4AvgAAAADAAIAAAAAAAAAAQAAAyD/OAAAAfQAFAAUAbgAAQAA" +
        "AAAAAAAAAAAAAAAAAAMAAFAAAAMAAAADAZMBkAAFAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAA" +
        "AAA/Pz8/AAAAIABBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAQANgABAAAAAAABAAQAAAABAAAAAAACAAcABAADAAEECQAB" +
        "AAgACwADAAEECQACAA4AE0RlbW9SZWd1bGFyAEQAZQBtAG8AUgBlAGcAdQBsAGEAcgAAAAACAAAAAwAAABQAAwABAAAAFAAEACgAAAAG" +
        "AAQAAQACACAAQf//AAAAIABB////4f/BAAEAAAAAAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEABAEAAQEBDURlbW8t" +
        "UmVndWxhcgABAQEPn4v4TPmMBbcPi9cSvBEAAAAAAAABACIAAwEBBAcV+IgO944O+GCfFvdm+Yz3Zv2MBQ4B9AAAAPoAAAHMABQ=";
    private const string Woff2 = "data:font/woff2;base64," +
        "d09GMgABAAAAAAEkAAoAAAAAAnAAAADcAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAPAoYOAE2AiQDDAsIAAQgBVcHKBvYAegvCmNj" +
        "5tSTupctpojH84spCiXiv4Zu3/1Lo9QbT2lCYZkoFStwJjYeY1AwvjW3MXDs5mycGq8hnUIIKh737oKMxpc4f/ducBxRADLocmSDyjJM" +
        "sthgusdYHK5tD8NGlftoojMD3FnhxJJO2NVQGEowdDeY6qI5sfz/x7P/j/8bAUCBKYLCFNABpLZXjE4dCMJGdbXvdV71DE/xFj4xsm6j" +
        "NBDq5B95MYysBQBQecEXeTAEpQQ0AAB0twKiI6CZ6Ur6QsxtN5s9x1uhX6IO52hJovZGOYAqxQUAAA==";
    private const string Png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWJiYGBgAAAAAP//XRcpzQAAAAZJREFUAwAADwADJDd96QAAAABJRU5ErkJggg==";
    private const string WebP = "data:image/webp;base64,UklGRkAAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAAFZQOCAYAAAAMAEAnQEqAQABAAFAJiWkAANwAP79NmgA";

    [Test]
    public async Task Only_leader_updates_settings_and_public_branding_contains_no_internal_data()
    {
        using var visitor = FunctionalTestSetup.CreateClient();
        using var leader = await Login(Roles.AdminL1);
        using var moderator = await Login(Roles.AdminL2);
        using var employee = await Login(Roles.User);
        (await visitor.GetAsync(Route)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var defaults = (await employee.GetFromJsonAsync<EnterpriseDto>(Route))!;
        defaults.Version.ShouldBe(Guid.Empty);
        defaults.ObjectMode.ShouldBe("required");
        defaults.SystemName.ShouldBe("IdeaHub");
        defaults.Fields.ShouldBe(ProposalFields.Default);
        var changes = defaults with
        {
            CompanyName = "Завод", Logo = Png, Pattern = WebP, WelcomeText = "Проверка",
            SupportEmail = "ideas@example.test", TimeZone = "Asia/Omsk", Currency = "KZT",
            Fields = defaults.Fields with { CurrentFlaws = new("Ситуация", "Опишите проблему") }
        };
        (await visitor.PutAsJsonAsync(Route, changes)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await moderator.PutAsJsonAsync(Route, changes)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await employee.PutAsJsonAsync(Route, changes)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var saved = await Save(leader, changes);
        saved.Version.ShouldNotBe(defaults.Version);
        saved.ShouldBe(changes with { Version = saved.Version });
        (await employee.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(saved);
        (await leader.PutAsJsonAsync(Route, defaults)).StatusCode.ShouldBe(HttpStatusCode.Conflict);

        var branding = await visitor.GetFromJsonAsync<JsonElement>(Route + "public");
        branding.EnumerateObject().Select(p => p.Name).Order().ShouldBe(
            new[] { "brandColor", "companyName", "customFont", "customFontName", "fontFamily",
                "logo", "shortName", "systemName", "textColor" });
        branding.GetProperty("companyName").GetString().ShouldBe(changes.CompanyName);
        branding.GetProperty("logo").GetString().ShouldBe(Png);
        await Save(leader, saved with { Logo = null, Pattern = null });
        (await visitor.GetFromJsonAsync<JsonElement>(Route + "public"))
            .GetProperty("logo").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Test]
    public async Task Typography_is_saved_and_only_the_active_font_is_public()
    {
        using var visitor = FunctionalTestSetup.CreateClient();
        using var leader = await Login(Roles.AdminL1);
        using var employee = await Login(Roles.User);
        using var moderator = await Login(Roles.AdminL2);
        var saved = (await leader.GetFromJsonAsync<EnterpriseDto>(Route))!;
        saved.TextColor.ShouldBeNull();
        foreach (var (data, name) in new[] { (Ttf, "Demo.ttf"), (Otf, "Demo.otf"), (Woff2, "Demo.woff2") })
        {
            saved = await Save(leader, saved with
            {
                FontFamily = "custom", TextColor = "#1A2b3c", CustomFont = data, CustomFontName = name
            });
            var active = await visitor.GetFromJsonAsync<JsonElement>(Route + "public");
            active.GetProperty("textColor").GetString().ShouldBe("#1A2b3c");
            active.GetProperty("customFont").GetString().ShouldBe(data);
            active.GetProperty("customFontName").GetString().ShouldBe(name);
        }

        (await employee.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(saved);
        saved = await Save(leader, saved with { FontFamily = "Manrope" });
        var withoutFont = saved with { CustomFont = null, CustomFontName = null };
        (await employee.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(withoutFont);
        (await moderator.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(withoutFont);
        (await leader.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(saved);
        var inactive = await visitor.GetFromJsonAsync<JsonElement>(Route + "public");
        inactive.GetProperty("customFont").ValueKind.ShouldBe(JsonValueKind.Null);
        inactive.GetProperty("customFontName").ValueKind.ShouldBe(JsonValueKind.Null);
        var legacy = JsonSerializer.SerializeToNode(saved, JsonSerializerOptions.Web)!.AsObject();
        legacy.Remove("textColor");
        legacy.Remove("customFont");
        legacy.Remove("customFontName");
        (await leader.PutAsJsonAsync(Route, legacy)).EnsureSuccessStatusCode();
        saved = (await leader.GetFromJsonAsync<EnterpriseDto>(Route))!;
        saved.CustomFont.ShouldBe(Woff2);
        saved.CustomFontName.ShouldBe("Demo.woff2");
        saved.TextColor.ShouldBe("#1A2b3c");

        saved = await Save(leader, saved with { TextColor = null, CustomFont = null, CustomFontName = null });
        saved.TextColor.ShouldBeNull();
        saved.CustomFont.ShouldBeNull();
        saved.CustomFontName.ShouldBeNull();
    }

    [Test]
    public async Task Invalid_settings_do_not_change_version_or_existing_fields()
    {
        using var leader = await Login(Roles.AdminL1);
        var original = (await leader.GetFromJsonAsync<EnterpriseDto>(Route))!;
        var font = original with { FontFamily = "custom", CustomFont = Ttf, CustomFontName = "Demo.ttf" };
        var brokenTable = Convert.FromBase64String(Ttf.Split(',')[1]);
        brokenTable[20] = 0xff; // Смещение первой таблицы вне файла.
        var brokenStream = Convert.FromBase64String(Woff2.Split(',')[1]);
        Array.Clear(brokenStream, 80, brokenStream.Length - 80);
        foreach (var invalid in new[]
        {
            original with { ObjectMode = "disabled" },
            original with { BrandColor = "red" },
            original with { TextColor = "#abc" },
            original with { FontFamily = "custom" },
            font with { CustomFontName = "../Demo.ttf" },
            font with { CustomFontName = null },
            font with { CustomFontName = "Demo\nttf" },
            font with { CustomFontName = new string('x', 81) },
            font with { CustomFont = "https://example.test/font.ttf" },
            font with { CustomFont = Ttf.Replace("font/ttf", "font/otf") },
            font with { CustomFont = "data:font/ttf;base64," + Convert.ToBase64String(brokenTable) },
            font with { CustomFont = "data:font/woff2;base64," + Convert.ToBase64String(brokenStream) },
            font with { CustomFont = "data:font/otf;base64," + Convert.ToBase64String(new byte[1024 * 1024 + 1]) },
            original with { TimeZone = "unknown" },
            original with { SystemName = " " },
            original with { SupportEmail = "test" },
            original with { Fields = null! },
            original with { Fields = original.Fields with { Title = new(new string('x', 81), "") } },
            original with { Pattern = "https://example.test/image.png" },
            original with { Logo = "data:image/png;base64,SGVsbG8=" },
            original with { Logo = Png.Replace("image/png", "image/jpeg") },
            original with { Logo = "data:image/png;base64," + Convert.ToBase64String(new byte[2 * 1024 * 1024 + 1]) }
        })
            (await leader.PutAsJsonAsync(Route, invalid)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await leader.GetFromJsonAsync<EnterpriseDto>(Route)).ShouldBe(original);
    }

    [Test]
    public async Task Object_mode_applies_to_creation_editing_and_submission_without_erasing_hidden_data()
    {
        var dept = new Department { Name = "Цех" };
        await TestApp.AddAsync(dept);
        using var leader = await Login(Roles.AdminL1);
        using var employee = await Login(Roles.User);
        var settings = (await leader.GetFromJsonAsync<EnterpriseDto>(Route))!;
        var input = new
        {
            title = "Идея", currentFlaws = "Проблема", proposedSolution = "Решение",
            improvementObject = "Участок", targetDepartmentId = dept.Id
        };
        var empty = input with { improvementObject = "" };
        (await employee.PostAsJsonAsync(Ideas, empty)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var original = await Create(input);
        settings = await Save(leader, settings with { ObjectMode = "optional" });
        var optional = await Create(empty);
        (await employee.PostAsJsonAsync(Ideas, empty with { currentFlaws = "" }))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await employee.PostAsync(optional + "/submit", null)).StatusCode.ShouldBe(HttpStatusCode.OK);

        settings = await Save(leader, settings with { ObjectMode = "hidden" });
        var hidden = await Create(input);
        (await employee.GetFromJsonAsync<JsonElement>(hidden)).GetProperty("improvementObject").GetString().ShouldBe("");
        var card = await employee.GetFromJsonAsync<JsonElement>(original);
        (await employee.PutAsJsonAsync(original, new
        {
            input.title, input.currentFlaws, input.proposedSolution, input.targetDepartmentId,
            improvementObject = "Заменить", version = card.GetProperty("version")
        })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await employee.GetFromJsonAsync<JsonElement>(original))
            .GetProperty("improvementObject").GetString().ShouldBe(input.improvementObject);

        await Save(leader, settings with { ObjectMode = "required" });
        (await employee.PostAsync(hidden + "/submit", null)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var draft = await employee.GetFromJsonAsync<JsonElement>(hidden);
        draft.GetProperty("registrationNumber").ValueKind.ShouldBe(JsonValueKind.Null);
        draft.GetProperty("history").GetArrayLength().ShouldBe(0);
        (await employee.PostAsync(original + "/submit", null)).StatusCode.ShouldBe(HttpStatusCode.OK);

        async Task<string> Create(object body)
        {
            using var response = await employee.PostAsJsonAsync(Ideas, body);
            return Ideas + await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<Guid>();
        }
    }

    private static async Task<EnterpriseDto> Save(HttpClient leader, EnterpriseDto changes)
    {
        using var response = await leader.PutAsJsonAsync(Route, changes);
        return (await response.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<EnterpriseDto>())!;
    }

    private static async Task<HttpClient> Login(string role)
    {
        const string password = "SettingsTest1!";
        var email = role + "@example.test";
        await TestApp.RunAsUserAsync(email, password, [role]);
        var client = FunctionalTestSetup.CreateClient();
        (await client.PostAsJsonAsync("/api/Users/login?useCookies=true", new { email, password }))
            .EnsureSuccessStatusCode();
        return client;
    }
}
