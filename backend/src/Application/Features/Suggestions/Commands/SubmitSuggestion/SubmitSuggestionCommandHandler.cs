using KaizenBoard.Application.Common.Exceptions;
using KaizenBoard.Application.Common.Interfaces;
using KaizenBoard.Domain.Entities;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace KaizenBoard.Application.Features.Suggestions.Commands.SubmitSuggestion;

public class SubmitSuggestionCommandHandler : IRequestHandler<SubmitSuggestionCommand, string>
{
    private readonly IApplicationDbContext _context;
    private readonly IUser _user;

    public SubmitSuggestionCommandHandler(IApplicationDbContext context, IUser user)
    {
        _context = context;
        _user = user;
    }

    public async Task<string> Handle(SubmitSuggestionCommand request, CancellationToken cancellationToken)
    {
        var suggestion = await _context.Suggestions
            .ExcludeForeignDrafts(_user.Id)
            .FirstOrDefaultAsync(s => s.Id == request.Id, cancellationToken);

        if (suggestion == null) 
            throw new NotFoundException(nameof(Suggestion), request.Id.ToString());

        // Проверка владельца (B03.2)
        if (suggestion.CreatedBy != _user.Id)
            throw new ForbiddenAccessException();

        if (request.ExpectedSubmissionCount is int expected && expected != suggestion.SubmissionCount)
            throw new InvalidOperationException("Предложение уже подавалось. Обновите карточку перед повторной подачей.");

        // Поле могло стать обязательным уже после сохранения черновика.
        if (Suggestion.CanSubmit(suggestion.Status) && string.IsNullOrWhiteSpace(suggestion.ImprovementObject))
            await SuggestionInputRules.ResolveImprovementObjectAsync(
                _context, suggestion.ImprovementObject, suggestion.ImprovementObject, cancellationToken);

        var previous = suggestion.Status;
        var number = string.IsNullOrWhiteSpace(suggestion.RegistrationNumber)
            ? await _context.NextRegistrationNumberAsync(cancellationToken)
            : suggestion.RegistrationNumber;
        suggestion.Submit(number);
        suggestion.RecordActivity(previous, _user.Id!, null, false);
        await _context.SaveChangesAsync(cancellationToken);

        return number;
    }
}
