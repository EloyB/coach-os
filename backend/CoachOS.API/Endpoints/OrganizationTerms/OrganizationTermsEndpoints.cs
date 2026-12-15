using CoachOS.API.Extensions;
using CoachOS.API.Filters;
using CoachOS.Application.OrganizationTerms;
using CoachOS.Application.OrganizationTerms.DTOs;
using CoachOS.Domain.Models;

namespace CoachOS.API.Endpoints.OrganizationTerms;

public class OrganizationTermsEndpoints : IEndpoint
{
    public void MapEndpoint(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/organization/terms")
            .RequireAuthorization(policy => policy.RequireRole("Admin"))
            .WithTags("OrganizationTerms");

        group.MapGet("", async (IOrganizationTermsService service, HttpContext ctx, CancellationToken ct) =>
            ToHttp(await service.GetAsync(ctx.GetOrganizationId(), ct)));

        group.MapPut("", async (
            SaveOrganizationTermsRequest request,
            IOrganizationTermsService service,
            HttpContext ctx,
            CancellationToken ct) =>
            ToHttp(await service.SaveAsync(ctx.GetOrganizationId(), ctx.GetUserId(), request, ct)))
            .AddEndpointFilter<ValidationFilter<SaveOrganizationTermsRequest>>();

        group.MapDelete("", async (IOrganizationTermsService service, HttpContext ctx, CancellationToken ct) =>
            ToHttp(await service.DeactivateAsync(ctx.GetOrganizationId(), ct)));
    }

    private static IResult ToHttp(Result<OrganizationTermsDto> result) =>
        result.IsSuccess ? Results.Ok(result.Value) : result.ToErrorResult();
}
