using CoachOS.API.Extensions;
using CoachOS.API.Filters;
using CoachOS.Application.Camps;
using CoachOS.Application.Camps.DTOs;
using CoachOS.Domain.Models;

namespace CoachOS.API.Endpoints.Camps;

/// <summary>Annuleert een volledig kamp en verwittigt alle deelnemers.</summary>
public class CancelCampEndpoint : IEndpoint
{
    public void MapEndpoint(IEndpointRouteBuilder app)
    {
        app.MapPost("/camps/{id:guid}/cancel",
            async (Guid id, CancelCampRequest request, ICampService service, HttpContext ctx, CancellationToken ct) =>
            {
                Result result = await service.CancelAsync(id, ctx.GetOrganizationId(), request, ct);
                return result.IsSuccess ? Results.NoContent() : result.ToErrorResult();
            })
        .RequireAuthorization(policy => policy.RequireRole("Admin", "Trainer"))
        .AddEndpointFilter<ValidationFilter<CancelCampRequest>>()
        .WithTags("Camps");
    }
}
