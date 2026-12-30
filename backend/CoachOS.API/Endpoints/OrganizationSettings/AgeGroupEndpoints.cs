using CoachOS.API.Extensions;
using CoachOS.API.Filters;
using CoachOS.Application.AgeGroups;
using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Domain.Models;

namespace CoachOS.API.Endpoints.OrganizationSettings;

public class AgeGroupEndpoints : IEndpoint
{
    public void MapEndpoint(IEndpointRouteBuilder app)
    {
        RouteGroupBuilder group = app.MapGroup("/organization/age-groups").WithTags("AgeGroups");

        // Iedereen in de organisatie leest ze: de planning en de lesmomenten kleuren er hun tegels mee.
        group.MapGet("", async (IAgeGroupService service, HttpContext ctx, CancellationToken ct) =>
            ToHttp(await service.GetAsync(ctx.GetOrganizationId(), ct)))
            .RequireAuthorization();

        group.MapPut("", async (
            SaveAgeGroupsRequest request,
            IAgeGroupService service,
            HttpContext ctx,
            CancellationToken ct) =>
            ToHttp(await service.ReplaceAsync(ctx.GetOrganizationId(), request, ct)))
            .RequireAuthorization(policy => policy.RequireRole("Admin"))
            .AddEndpointFilter<ValidationFilter<SaveAgeGroupsRequest>>();
    }

    private static IResult ToHttp(Result<AgeGroupsDto> result) =>
        result.IsSuccess ? Results.Ok(result.Value) : result.ToErrorResult();
}
