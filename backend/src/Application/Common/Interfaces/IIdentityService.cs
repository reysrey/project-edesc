using KaizenBoard.Application.Common.Models;

namespace KaizenBoard.Application.Common.Interfaces;

public interface IIdentityService
{
    Task<string?> GetUserNameAsync(string userId);

    /// <summary>При отсутствии ФИО логин доступен только самому автору.</summary>
    Task<string?> GetUserDisplayNameAsync(string userId, string viewerId);

    Task<Dictionary<string, string?>> GetUserDisplayNamesAsync(
        IEnumerable<string?> userIds, string viewerId, CancellationToken cancellationToken);

    Task<bool> IsInRoleAsync(string userId, string role);

    Task<bool> AuthorizeAsync(string userId, string policyName);

    Task<(Result Result, string UserId)> CreateUserAsync(string userName, string password);

    Task<Result> DeleteUserAsync(string userId);
}
