using CoachOS.Application.OrganizationTerms.DTOs;
using FluentValidation;

namespace CoachOS.Application.OrganizationTerms.Validators;

public class SaveOrganizationTermsRequestValidator : AbstractValidator<SaveOrganizationTermsRequest>
{
    public SaveOrganizationTermsRequestValidator()
    {
        RuleFor(r => r.Type).Must(t => t is "link" or "text").WithMessage("Kies een link of een tekst.");

        When(r => r.Type == "link", () => RuleFor(r => r.Url)
            .Must(IsWebAddress).WithMessage("Geef een geldige link die begint met http:// of https://.")
            .MaximumLength(2000).WithMessage("De link is te lang."));

        When(r => r.Type == "text", () => RuleFor(r => r.Content)
            .NotEmpty().WithMessage("Schrijf de tekst van de voorwaarden.")
            .MaximumLength(50_000).WithMessage("De tekst is te lang."));
    }

    private static bool IsWebAddress(string? url) =>
        Uri.TryCreate(url?.Trim(), UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
}
