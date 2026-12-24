using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text.Json.Serialization;
using KaizenBoard.Application.Common.Interfaces;
using KaizenBoard.Domain.Constants;
using KaizenBoard.Domain.Entities;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Settings = KaizenBoard.Domain.Entities.EnterpriseSettings;

namespace KaizenBoard.Web.Endpoints;

public class EnterpriseSettings : IEndpointGroup
{
    public static void Map(RouteGroupBuilder groupBuilder)
    {
        groupBuilder.MapGet(GetPublicBranding, "public").AllowAnonymous();
        groupBuilder.MapGet(GetEnterpriseSettings, "/").RequireAuthorization();
        groupBuilder.MapPut(UpdateEnterpriseSettings, "/")
            .RequireAuthorization(policy => policy.RequireRole(Roles.AdminL1))
            // Два изображения по 2 МиБ и шрифт до 1 МиБ в base64 плюс текстовые поля.
            .WithMetadata(new RequestSizeLimitAttribute(8 * 1024 * 1024))
            .Produces<ProblemDetails>(StatusCodes.Status409Conflict);
    }

    public record Branding(string CompanyName, string ShortName, string SystemName,
        string BrandColor, string FontFamily, string? Logo, string? TextColor,
        string? CustomFont, string? CustomFontName);

    public static async Task<Ok<Branding>> GetPublicBranding(
        IApplicationDbContext context, CancellationToken cancellationToken)
    {
        var branding = await context.EnterpriseSettings.AsNoTracking()
            .Select(s => new Branding(s.CompanyName, s.ShortName, s.SystemName, s.BrandColor, s.FontFamily,
                s.Logo, s.TextColor, s.FontFamily == "custom" ? s.CustomFont : null,
                s.FontFamily == "custom" ? s.CustomFontName : null))
            .SingleOrDefaultAsync(cancellationToken);
        var defaults = new Settings();
        return TypedResults.Ok(branding ?? new Branding(defaults.CompanyName, defaults.ShortName,
            defaults.SystemName, defaults.BrandColor, defaults.FontFamily, defaults.Logo, null, null, null));
    }

    public static async Task<Ok<EnterpriseDto>> GetEnterpriseSettings(
        IApplicationDbContext context, ClaimsPrincipal user, CancellationToken cancellationToken)
    {
        var settings = await context.EnterpriseSettings.AsNoTracking().SingleOrDefaultAsync(cancellationToken);
        var dto = EnterpriseDto.From(settings ?? new Settings());
        if (dto.FontFamily != "custom" && !user.IsInRole(Roles.AdminL1))
            dto = dto with { CustomFont = null, CustomFontName = null };
        return TypedResults.Ok(dto);
    }

    public static async Task<Results<Ok<EnterpriseDto>, ValidationProblem>> UpdateEnterpriseSettings(
        IApplicationDbContext context, EnterpriseDto request, CancellationToken cancellationToken)
    {
        var errors = request.Validate();
        if (errors.Count != 0)
            return TypedResults.ValidationProblem(errors);

        var stored = await context.EnterpriseSettings.SingleOrDefaultAsync(cancellationToken);
        if ((stored?.Version ?? Guid.Empty) != request.Version)
            throw new InvalidOperationException("Настройки уже изменились. Загрузите актуальные значения.");

        var settings = stored ?? new Settings();
        settings.CompanyName = request.CompanyName.Trim();
        settings.ShortName = request.ShortName.Trim();
        settings.SystemName = request.SystemName.Trim();
        settings.WelcomeText = request.WelcomeText.Trim();
        settings.SupportContact = request.SupportContact.Trim();
        settings.SupportEmail = request.SupportEmail.Trim();
        settings.TimeZone = request.TimeZone;
        settings.Currency = request.Currency;
        settings.BrandColor = request.BrandColor;
        // Старый клиент не передаёт новые свойства. Явный null сбрасывает настройку.
        if (request.HasTextColor)
            settings.TextColor = request.TextColor;
        if (request.HasCustomFont)
        {
            settings.CustomFont = request.CustomFont;
            settings.CustomFontName = request.CustomFontName?.Trim();
        }
        settings.FontFamily = request.FontFamily;
        settings.Logo = request.Logo;
        settings.Pattern = request.Pattern;
        settings.FormHint = request.FormHint.Trim();
        settings.ObjectMode = request.ObjectMode;
        settings.Fields = request.Fields;
        settings.Version = Guid.NewGuid();
        if (stored is null)
            context.EnterpriseSettings.Add(settings);
        await context.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(EnterpriseDto.From(settings));
    }

    public record EnterpriseDto(
        string CompanyName, string ShortName, string SystemName, string WelcomeText, string SupportContact,
        string SupportEmail, string TimeZone, string Currency, string BrandColor, string FontFamily,
        [property: JsonRequired] string? Logo, [property: JsonRequired] string? Pattern,
        string FormHint, string ObjectMode, ProposalFields Fields, [property: JsonRequired] Guid Version)
    {
        internal bool HasTextColor { get; private set; }
        internal bool HasCustomFont { get; private set; }
        public string? TextColor { get; init { field = value; HasTextColor = true; } }
        public string? CustomFont { get; init { field = value; HasCustomFont = true; } }
        public string? CustomFontName { get; init; }

        public static EnterpriseDto From(Settings s) =>
            new(s.CompanyName, s.ShortName, s.SystemName, s.WelcomeText, s.SupportContact, s.SupportEmail,
                s.TimeZone, s.Currency, s.BrandColor, s.FontFamily, s.Logo, s.Pattern, s.FormHint,
                s.ObjectMode, s.Fields, s.Version)
            {
                TextColor = s.TextColor, CustomFont = s.CustomFont, CustomFontName = s.CustomFontName
            };

        internal Dictionary<string, string[]> Validate()
        {
            var errors = new Dictionary<string, string[]>();
            void Text(string key, string? value, int limit)
            {
                if (value is null || value.Length > limit || value.Contains('\0'))
                    errors[key] = [$"Укажите текст длиной до {limit} символов."];
            }
            void Field(string key, ProposalField? field)
            {
                Text($"fields.{key}.label", field?.Label, 80);
                Text($"fields.{key}.hint", field?.Hint, 135);
            }

            Text("companyName", CompanyName, 100);
            Text("shortName", ShortName, 42);
            Text("systemName", SystemName, 32);
            Text("welcomeText", WelcomeText, 135);
            Text("supportContact", SupportContact, 64);
            Text("supportEmail", SupportEmail, 100);
            Text("formHint", FormHint, 140);
            if (string.IsNullOrWhiteSpace(SystemName))
                errors["systemName"] = ["Укажите название системы."];
            if (!string.IsNullOrWhiteSpace(SupportEmail) && !new EmailAddressAttribute().IsValid(SupportEmail.Trim()))
                errors["supportEmail"] = ["Проверьте адрес электронной почты."];
            if (TimeZone is not ("Europe/Kaliningrad" or "Europe/Moscow" or "Europe/Samara" or
                "Asia/Yekaterinburg" or "Asia/Omsk" or "Asia/Krasnoyarsk" or "Asia/Irkutsk" or
                "Asia/Yakutsk" or "Asia/Vladivostok" or "Asia/Magadan" or "Asia/Kamchatka"))
                errors["timeZone"] = ["Выберите часовой пояс из списка."];
            if (Currency is not ("RUB" or "KZT" or "BYN" or "USD" or "EUR"))
                errors["currency"] = ["Выберите валюту из списка."];
            static bool IsColor(string? value) =>
                value is { Length: 7 } && value[0] == '#' && value.Skip(1).All(char.IsAsciiHexDigit);
            if (!IsColor(BrandColor))
                errors["brandColor"] = ["Цвет должен иметь формат #RRGGBB."];
            if (TextColor is not null && !IsColor(TextColor))
                errors["textColor"] = ["Цвет текста должен иметь формат #RRGGBB."];
            if (FontFamily is not ("Manrope" or "system-ui" or "custom"))
                errors["fontFamily"] = ["Выберите доступный шрифт."];
            if (CustomFont is null ? FontFamily == "custom" : !BrandingFont.IsValid(CustomFont))
                errors["customFont"] = [BrandingFont.Error];
            if (CustomFont is null ? CustomFontName is not null :
                string.IsNullOrWhiteSpace(CustomFontName) || CustomFontName.Length > 80 ||
                CustomFontName.Any(c => char.IsControl(c) || c is '/' or '\\' or ':'))
                errors["customFontName"] = ["Укажите имя шрифта до 80 символов без пути к файлу."];
            if (ObjectMode is not ("required" or "optional" or "hidden"))
                errors["objectMode"] = ["Укажите допустимый режим поля «Объект улучшения»."];
            if (Logo is not null && !BrandingImage.IsValid(Logo))
                errors["logo"] = [BrandingImage.Error];
            if (Pattern is not null && !BrandingImage.IsValid(Pattern))
                errors["pattern"] = [BrandingImage.Error];
            Field("title", Fields?.Title);
            Field("improvementObject", Fields?.ImprovementObject);
            Field("targetDepartmentId", Fields?.TargetDepartmentId);
            Field("currentFlaws", Fields?.CurrentFlaws);
            Field("proposedSolution", Fields?.ProposedSolution);
            return errors;
        }
    }
}
