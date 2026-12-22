using System.Security.Claims;
using KaizenBoard.Infrastructure.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;

namespace KaizenBoard.Web.Infrastructure;

internal sealed class SessionValidationMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, SignInManager<ApplicationUser> signIn)
    {
        // Проверяем и cookie, и bearer сразу после смены роли. Публичный вход
        // должен оставаться доступным, даже если браузер прислал старую cookie.
        if (context.User.Identity is ClaimsIdentity { IsAuthenticated: true } identity &&
            context.GetEndpoint()?.Metadata.GetMetadata<IAuthorizeData>() is not null)
        {
            var user = await signIn.ValidateSecurityStampAsync(context.User);
            if (user is null)
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }

            // При удалении подразделения FK обнуляется без изменения security stamp.
            if (user.DepartmentId is null && identity.FindFirst("department_id") is { } department)
                identity.RemoveClaim(department);
        }

        await next(context);
    }
}
