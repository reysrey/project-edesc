using KaizenBoard.Domain.Enums;

namespace KaizenBoard.Application.Features.Analytics;

public sealed record AnalyticsReport(
    int Total, int Approved, int Implemented, int Overdue, int SupportCount,
    int Resubmissions, int UnknownSubmissionDateCount,
    double? AverageDecisionHours, int DecisionSampleSize,
    double? AverageImplementationHours, int ImplementationSampleSize,
    decimal? EconomicEffectAmount, int EconomicEffectSampleSize,
    IReadOnlyList<StatusCount> ByStatus, IReadOnlyList<DepartmentSummary> ByDepartment,
    IReadOnlyList<AnalyticsItem> Recent, IReadOnlyList<AnalyticsItem> ImplementedItems);

public sealed record StatusCount(SuggestionStatus Status, int Count);

public sealed record DepartmentSummary(Guid DepartmentId, string DepartmentName, int Total,
    int Approved, int Implemented, int Overdue, int SupportCount);

public sealed record AnalyticsItem(Guid Id, string Title, string? RegistrationNumber,
    SuggestionStatus Status, DateTimeOffset? SubmittedAt);
