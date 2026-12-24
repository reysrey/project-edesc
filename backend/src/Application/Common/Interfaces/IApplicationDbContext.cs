using KaizenBoard.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Application.Common.Interfaces;

public interface IApplicationDbContext
{
    Task<int> SaveChangesAsync(CancellationToken cancellationToken);
    Task<string> NextRegistrationNumberAsync(CancellationToken cancellationToken);
    DbSet<Department> Departments { get; }
    DbSet<Suggestion> Suggestions { get; }
    DbSet<Template> Templates { get; }
    DbSet<ServiceSettings> ServiceSettings { get; }
    DbSet<EnterpriseSettings> EnterpriseSettings { get; }
    DbSet<SuggestionSupport> SuggestionSupports { get; }
    DbSet<SuggestionActivity> SuggestionActivities { get; }
}
