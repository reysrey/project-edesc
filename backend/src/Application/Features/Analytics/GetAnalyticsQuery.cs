using KaizenBoard.Application.Common.Interfaces;
using KaizenBoard.Application.Common.Security;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Application.Features.Analytics;

[Authorize(Roles = Roles.AdminL1)]
public sealed record GetAnalyticsQuery(DateOnly? From, DateOnly? To, Guid? DepartmentId, int ImplementedPage)
    : IRequest<AnalyticsReport>;

public sealed class GetAnalyticsQueryHandler(IApplicationDbContext db, TimeProvider time)
    : IRequestHandler<GetAnalyticsQuery, AnalyticsReport>
{
    private const int PageSize = 10;

    public async Task<AnalyticsReport> Handle(GetAnalyticsQuery request, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var suggestions = db.Suggestions.AsNoTracking().Where(s => s.Status != SuggestionStatus.Draft);
        if (request.DepartmentId is { } departmentId)
            suggestions = suggestions.Where(s => s.TargetDepartmentId == departmentId);

        // Одна строка истории на идею. Дата создания черновика и повторная подача
        // не заменяют неизвестную дату первой подачи в старых данных.
        var history = db.SuggestionActivities.GroupBy(a => a.SuggestionId).Select(g => new
        {
            Id = g.Key,
            Submitted = g.Min(a => a.FromStatus == SuggestionStatus.Draft && a.ToStatus == SuggestionStatus.Submitted
                ? (DateTimeOffset?)a.OccurredAt : null),
            Decision = g.Min(a => a.ToStatus == SuggestionStatus.ApprovedPlanning || a.ToStatus == SuggestionStatus.Rejected
                ? (DateTimeOffset?)a.OccurredAt : null),
            Approved = g.Min(a => a.ToStatus == SuggestionStatus.ApprovedPlanning ? (DateTimeOffset?)a.OccurredAt : null),
            Implemented = g.Min(a => a.ToStatus == SuggestionStatus.Implemented ? (DateTimeOffset?)a.OccurredAt : null),
            Resubmissions = g.Count(a => a.ToStatus == SuggestionStatus.Submitted &&
                (a.FromStatus == SuggestionStatus.ReturnedByManager || a.FromStatus == SuggestionStatus.RevisionRequired))
        });

        var rows = from s in suggestions
                   join h in history on s.Id equals h.Id into events
                   from h in events.DefaultIfEmpty()
                   select new { Idea = s, h.Submitted, h.Decision, h.Approved, h.Implemented, Resubmissions = (int?)h.Resubmissions };
        var unknown = await rows.CountAsync(r => r.Submitted == null, cancellationToken);
        if (request.From is { } from)
            rows = rows.Where(r => r.Submitted >= from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));
        if (request.To is { } to)
            rows = to == DateOnly.MaxValue
                ? rows.Where(r => r.Submitted != null)
                : rows.Where(r => r.Submitted < to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));

        // PostgreSQL агрегирует по подразделению и статусу. В память передаём
        // суммы и размеры выборок, чтобы не усреднять средние разных групп.
        var measures =
            from r in rows
            join d in db.Departments on r.Idea.TargetDepartmentId equals d.Id
            select new
            {
                DepartmentId = d.Id,
                DepartmentName = d.Name,
                r.Idea.Status,
                Overdue = (r.Idea.Status == SuggestionStatus.Submitted || r.Idea.Status == SuggestionStatus.InCommission)
                    && r.Idea.StatusDeadlineAt < now,
                SupportCount = r.Idea.Supports.Count,
                Resubmissions = r.Resubmissions ?? 0,
                DecisionHours = r.Decision >= r.Submitted
                    ? (double?)(r.Decision.Value - r.Submitted.Value).TotalHours : null,
                ImplementationHours = r.Idea.Status == SuggestionStatus.Implemented && r.Implemented >= r.Approved
                    ? (double?)(r.Implemented.Value - r.Approved.Value).TotalHours : null,
                Effect = r.Idea.Status == SuggestionStatus.Implemented && r.Idea.HasEconomicEffect
                    ? r.Idea.EconomicEffectAmount : null
            };
        var groups = await measures.GroupBy(r => new { r.DepartmentId, r.DepartmentName, r.Status })
            .Select(g => new
            {
                g.Key.DepartmentId, g.Key.DepartmentName, g.Key.Status,
                Total = g.Count(),
                Overdue = g.Count(r => r.Overdue),
                SupportCount = g.Sum(r => r.SupportCount),
                Resubmissions = g.Sum(r => r.Resubmissions),
                DecisionHours = g.Sum(r => r.DecisionHours),
                Decisions = g.Count(r => r.DecisionHours != null),
                ImplementationHours = g.Sum(r => r.ImplementationHours),
                Implementations = g.Count(r => r.ImplementationHours != null),
                Effect = g.Sum(r => r.Effect),
                Effects = g.Count(r => r.Effect != null)
            })
            .ToListAsync(cancellationToken);

        var statuses = groups.GroupBy(g => g.Status).OrderBy(g => g.Key)
            .Select(g => new StatusCount(g.Key, g.Sum(s => s.Total))).ToArray();
        var departments = groups.GroupBy(g => new { g.DepartmentId, g.DepartmentName })
            .Select(g => new DepartmentSummary(g.Key.DepartmentId, g.Key.DepartmentName, g.Sum(s => s.Total),
                g.Where(s => s.Status is SuggestionStatus.ApprovedPlanning or SuggestionStatus.InImplementation
                    or SuggestionStatus.Implemented).Sum(s => s.Total),
                g.Where(s => s.Status == SuggestionStatus.Implemented).Sum(s => s.Total),
                g.Sum(s => s.Overdue), g.Sum(s => s.SupportCount)))
            .OrderByDescending(d => d.Total).ThenBy(d => d.DepartmentName).ThenBy(d => d.DepartmentId).ToArray();

        Task<List<AnalyticsItem>> ReadCards(bool implementedOnly, int skip, int take)
        {
            var cards = implementedOnly ? rows.Where(r => r.Idea.Status == SuggestionStatus.Implemented) : rows;
            return cards.OrderBy(r => r.Submitted == null).ThenByDescending(r => r.Submitted).ThenBy(r => r.Idea.Id)
                .Skip(skip).Take(take)
                .Select(r => new AnalyticsItem(r.Idea.Id, r.Idea.Title, r.Idea.RegistrationNumber, r.Idea.Status, r.Submitted))
                .ToListAsync(cancellationToken);
        }

        var recent = await ReadCards(implementedOnly: false, 0, 5);
        var implemented = departments.Sum(d => d.Implemented);
        var offset = (request.ImplementedPage - 1L) * PageSize;
        List<AnalyticsItem> page = offset >= implemented ? [] : await ReadCards(implementedOnly: true, (int)offset, PageSize);

        var decisions = groups.Sum(g => g.Decisions);
        var implementations = groups.Sum(g => g.Implementations);
        var effects = groups.Sum(g => g.Effects);
        return new AnalyticsReport(
            departments.Sum(d => d.Total), departments.Sum(d => d.Approved), implemented,
            departments.Sum(d => d.Overdue), departments.Sum(d => d.SupportCount),
            groups.Sum(g => g.Resubmissions), unknown,
            decisions == 0 ? null : groups.Sum(g => g.DecisionHours) / decisions, decisions,
            implementations == 0 ? null : groups.Sum(g => g.ImplementationHours) / implementations, implementations,
            effects == 0 ? null : groups.Sum(g => g.Effect), effects,
            statuses, departments, recent, page);
    }
}
