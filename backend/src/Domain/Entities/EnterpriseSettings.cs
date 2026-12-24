namespace KaizenBoard.Domain.Entities;

public sealed class EnterpriseSettings
{
    public int Id { get; init; } = 1;
    public string CompanyName { get; set; } = "";
    public string ShortName { get; set; } = "";
    public string SystemName { get; set; } = "IdeaHub";
    public string WelcomeText { get; set; } = "";
    public string SupportContact { get; set; } = "";
    public string SupportEmail { get; set; } = "";
    public string TimeZone { get; set; } = "Europe/Moscow";
    public string Currency { get; set; } = "RUB";
    public string BrandColor { get; set; } = "#39775b";
    public string? TextColor { get; set; }
    public string FontFamily { get; set; } = "Manrope";
    public string? CustomFont { get; set; }
    public string? CustomFontName { get; set; }
    public string? Logo { get; set; }
    public string? Pattern { get; set; }
    public string FormHint { get; set; } = "";
    public string ObjectMode { get; set; } = "required";
    public ProposalFields Fields { get; set; } = ProposalFields.Default;
    public Guid Version { get; set; }
}

public sealed record ProposalField(string Label, string Hint);

public sealed record ProposalFields(ProposalField Title, ProposalField ImprovementObject,
    ProposalField TargetDepartmentId, ProposalField CurrentFlaws, ProposalField ProposedSolution)
{
    public static ProposalFields Default { get; } = new(
        new("", ""), new("", ""), new("", ""), new("", ""), new("", ""));
}
