using System.Data;
using System.Globalization;
using KaizenBoard.Application.Features.Analytics;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Infrastructure.Data;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Web.Endpoints;

public class Analytics : IEndpointGroup
{
    public static void Map(RouteGroupBuilder groupBuilder)
    {
        groupBuilder.MapGet(GetAnalytics, "/")
            .RequireAuthorization(policy => policy.RequireRole(Roles.AdminL1));
    }

    public static async Task<Results<Ok<AnalyticsReport>, ValidationProblem>> GetAnalytics(
        ISender sender, ApplicationDbContext db, CancellationToken cancellationToken,
        string? from, string? to, Guid? departmentId, int implementedPage = 1)
    {
        var errors = new Dictionary<string, string[]>();
        DateOnly? ReadDate(string? value, string field)
        {
            if (value is null) return null;
            if (DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out var date))
                return date;
            errors[field] = ["Укажите дату в формате ГГГГ-ММ-ДД."];
            return null;
        }

        var start = ReadDate(from, "from");
        var end = ReadDate(to, "to");
        if (start > end)
            errors["to"] = ["Конец периода не может быть раньше начала."];
        if (implementedPage < 1)
            errors["implementedPage"] = ["Номер страницы должен быть положительным."];
        if (errors.Count != 0)
            return TypedResults.ValidationProblem(errors);

        // Сводка и обе выборки карточек должны отражать один снимок реестра.
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, cancellationToken);
        var result = await sender.Send(new GetAnalyticsQuery(start, end, departmentId, implementedPage), cancellationToken);
        await snapshot.CommitAsync(cancellationToken);
        return TypedResults.Ok(result);
    }
}
