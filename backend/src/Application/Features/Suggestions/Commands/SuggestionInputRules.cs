using System.Linq.Expressions;
using FluentValidation;
using FluentValidation.Results;
using KaizenBoard.Application.Common.Interfaces;
using KaizenBoard.Domain.Entities;
using ValidationException = KaizenBoard.Application.Common.Exceptions.ValidationException;

namespace KaizenBoard.Application.Features.Suggestions.Commands;

internal static class SuggestionInputRules
{
    public static void Apply<T>(
        AbstractValidator<T> validator, Expression<Func<T, string>> title,
        Expression<Func<T, string>> problem, Expression<Func<T, string>> solution,
        Expression<Func<T, string>> improvementObject, Expression<Func<T, Guid>> department)
    {
        validator.RuleFor(title)
            .NotEmpty().WithMessage("Название обязательно.")
            .MaximumLength(200).WithMessage("Название не должно превышать 200 символов.");
        validator.RuleFor(problem)
            .NotEmpty().WithMessage("Описание проблемы обязательно.")
            .MaximumLength(10_000).WithMessage("Описание проблемы не должно превышать 10 000 символов.");
        validator.RuleFor(solution)
            .NotEmpty().WithMessage("Описание решения обязательно.")
            .MaximumLength(10_000).WithMessage("Описание решения не должно превышать 10 000 символов.");
        validator.RuleFor(improvementObject)
            .NotNull().WithMessage("Передайте объект улучшения строкой.")
            .MaximumLength(200).WithMessage("Объект улучшения не должен превышать 200 символов.");
        validator.RuleFor(department)
            .NotEmpty().WithMessage("Подразделение обязательно.");
    }

    // При скрытом поле не принимаем значение из устаревшей формы и не затираем историю.
    public static async Task<string> ResolveImprovementObjectAsync(IApplicationDbContext context,
        string value, string existing, CancellationToken cancellationToken)
    {
        var mode = await context.EnterpriseSettings.Select(s => s.ObjectMode)
            .SingleOrDefaultAsync(cancellationToken) ?? "required";
        if (mode == "hidden")
            return existing;
        if (mode == "required" && string.IsNullOrWhiteSpace(value))
            throw new ValidationException([new ValidationFailure(nameof(Suggestion.ImprovementObject),
                "Объект улучшения обязателен.")]);
        return value;
    }
}
