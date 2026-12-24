using KaizenBoard.Application.Common.Interfaces;
using KaizenBoard.Application.Common.Security;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Application.Features.Suggestions.Queries.ExportSuggestions;

[Authorize(Roles = Roles.AdminL1)]
public sealed record ExportSuggestionsQuery(Guid[] Ids, string[] Fields)
    : IRequest<List<Dictionary<string, object?>>>;

public sealed class ExportSuggestionsQueryValidator : AbstractValidator<ExportSuggestionsQuery>
{
    private static readonly HashSet<string> AllowedFields =
    [
        "authorName", "departmentName", "improvementObject", "currentFlaws", "proposedSolution",
        "expectedEffect", "commissionNote", "economicEffectAmount", "history", "supportCount"
    ];

    public ExportSuggestionsQueryValidator()
    {
        RuleFor(q => q.Ids).Must(ids => ids is { Length: > 0 and <= 100 } &&
                !ids.Contains(Guid.Empty) && ids.Distinct().Count() == ids.Length)
            .WithMessage("Выберите от 1 до 100 разных предложений.");
        RuleFor(q => q.Fields).Must(fields => fields is { Length: > 0 } && fields.Length <= AllowedFields.Count &&
                fields.All(AllowedFields.Contains) && fields.Distinct().Count() == fields.Length)
            .WithMessage("Выберите доступные поля экспорта без повторов.");
    }
}

public sealed class ExportSuggestionsQueryHandler(
    IApplicationDbContext db, IUser user, IIdentityService identity)
    : IRequestHandler<ExportSuggestionsQuery, List<Dictionary<string, object?>>>
{
    public async Task<List<Dictionary<string, object?>>> Handle(
        ExportSuggestionsQuery request, CancellationToken cancellationToken)
    {
        var userId = user.Id ?? throw new UnauthorizedAccessException();
        var settings = await db.ReadServiceSettingsAsync(cancellationToken);
        var visible = db.Suggestions.AsNoTracking()
            .ApplyVisibility(userId, user.Roles, user.DepartmentId, settings.BoardEnabled)
            .Where(s => request.Ids.Contains(s.Id));
        var fields = request.Fields.ToHashSet();
        var rows = await visible.Select(s => new
        {
            s.Id,
            Anonymous = fields.Contains("authorName") && s.IsAnonymous,
            AuthorId = fields.Contains("authorName") && !s.IsAnonymous ? s.CreatedBy : null,
            DepartmentName = fields.Contains("departmentName")
                ? db.Departments.Where(d => d.Id == s.TargetDepartmentId).Select(d => d.Name).FirstOrDefault()
                : null,
            ImprovementObject = fields.Contains("improvementObject") ? s.ImprovementObject : null,
            CurrentFlaws = fields.Contains("currentFlaws") ? s.CurrentFlaws : null,
            ProposedSolution = fields.Contains("proposedSolution") ? s.ProposedSolution : null,
            Before = fields.Contains("expectedEffect") ? s.ExpectedResultBefore : null,
            After = fields.Contains("expectedEffect") ? s.ExpectedResultAfter : null,
            Comment = !fields.Contains("commissionNote") ? null :
                !string.IsNullOrWhiteSpace(s.CommissionNote) ? s.CommissionNote :
                s.Activity.Where(a => !string.IsNullOrWhiteSpace(a.Note))
                    .OrderByDescending(a => a.OccurredAt).ThenByDescending(a => a.Id)
                    .Select(a => a.Note).FirstOrDefault(),
            Effect = fields.Contains("economicEffectAmount") && s.Status == SuggestionStatus.Implemented &&
                s.HasEconomicEffect ? s.EconomicEffectAmount : null,
            Supports = fields.Contains("supportCount") ? s.Supports.Count : 0
        }).ToDictionaryAsync(s => s.Id, cancellationToken);

        // В файле не используем логин вместо ФИО даже для предложений самого руководителя.
        var authors = await identity.GetUserDisplayNamesAsync(
            rows.Values.Select(s => s.AuthorId), string.Empty, cancellationToken);
        var events = fields.Contains("history")
            ? await visible.SelectMany(s => s.Activity)
                .OrderBy(a => a.OccurredAt).ThenBy(a => a.Id)
                .Select(a => new
                {
                    a.SuggestionId,
                    Entry = new { a.OccurredAt, a.FromStatus, a.ToStatus, a.Note }
                }).ToListAsync(cancellationToken)
            : [];
        var history = events.ToLookup(e => e.SuggestionId, e => e.Entry);

        // Не возвращаем ни служебные идентификаторы, ни значения невыбранных столбцов.
        var result = new List<Dictionary<string, object?>>(rows.Count);
        foreach (var id in request.Ids)
        {
            if (!rows.TryGetValue(id, out var row)) continue;
            var item = new Dictionary<string, object?> { ["id"] = id };
            if (fields.Contains("authorName"))
                item["authorName"] = row.Anonymous ? "Анонимно" :
                    row.AuthorId is null ? null : authors.GetValueOrDefault(row.AuthorId);
            if (fields.Contains("departmentName")) item["departmentName"] = row.DepartmentName;
            if (fields.Contains("improvementObject")) item["improvementObject"] = row.ImprovementObject;
            if (fields.Contains("currentFlaws")) item["currentFlaws"] = row.CurrentFlaws;
            if (fields.Contains("proposedSolution")) item["proposedSolution"] = row.ProposedSolution;
            if (fields.Contains("expectedEffect"))
            {
                item["expectedResultBefore"] = row.Before;
                item["expectedResultAfter"] = row.After;
            }
            if (fields.Contains("commissionNote")) item["commissionNote"] = row.Comment;
            if (fields.Contains("economicEffectAmount")) item["economicEffectAmount"] = row.Effect;
            if (fields.Contains("history")) item["history"] = history[id].ToArray();
            if (fields.Contains("supportCount")) item["supportCount"] = row.Supports;
            result.Add(item);
        }
        return result;
    }
}
