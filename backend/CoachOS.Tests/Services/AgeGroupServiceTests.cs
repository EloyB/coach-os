using AwesomeAssertions;
using CoachOS.Application.AgeGroups;
using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using CoachOS.Infrastructure.Repositories;
using Microsoft.EntityFrameworkCore;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class AgeGroupServiceTests
{
    private ApplicationDbContext _db = null!;
    private AgeGroupService _sut = null!;
    private Guid _org;
    private Guid _otherOrg;

    [SetUp]
    public async Task SetUp()
    {
        _db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options,
            new NoTenantContext());
        _org = Guid.NewGuid();
        _otherOrg = Guid.NewGuid();
        _db.Organizations.AddRange(
            new Organization { Id = _org, Name = "TC Eigen", Email = "a@test.be" },
            new Organization { Id = _otherOrg, Name = "TC Ander", Email = "b@test.be" });
        await _db.SaveChangesAsync();

        Mock<IUnitOfWork> unitOfWork = new();
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => _db.SaveChangesAsync(ct));
        _sut = new AgeGroupService(new AgeGroupRepository(_db), unitOfWork.Object);
    }

    private sealed class NoTenantContext : CoachOS.Application.Abstractions.ITenantContext
    {
        public Guid OrganizationId => Guid.Empty;
        public Guid UserId => Guid.Empty;
        public bool IsAuthenticated => false;
    }

    [TearDown]
    public void TearDown() => _db.Dispose();

    private static SaveAgeGroupsRequest Request(params AgeGroupDto[] groups) => new([.. groups]);

    [Test]
    public async Task Get_WithoutGroups_ReturnsEmptyList() =>
        (await _sut.GetAsync(_org)).Value!.Groups.Should().BeEmpty();

    [Test]
    public async Task Replace_StoresGroups_SortedByMinimumAge_WithOpenEndsInPlace()
    {
        var result = await _sut.ReplaceAsync(_org, Request(
            new AgeGroupDto("Volwassenen", 18, null, "indigo"),
            new AgeGroupDto("Tieners", 13, 17, "pink"),
            new AgeGroupDto("Kleuters", 4, 6, "emerald"),
            new AgeGroupDto("Tot 12", null, 12, "teal")));

        result.IsSuccess.Should().BeTrue();
        result.Value!.Groups.Select(g => g.Name).Should().Equal("Tot 12", "Kleuters", "Tieners", "Volwassenen");
        (await _sut.GetAsync(_org)).Value!.Groups.Select(g => g.Name).Should().Equal("Tot 12", "Kleuters", "Tieners", "Volwassenen");
    }

    [Test]
    public async Task Replace_ReplacesTheWholeList_AndTrimsNames()
    {
        await _sut.ReplaceAsync(_org, Request(new AgeGroupDto("Oud", 3, 6, "emerald"), new AgeGroupDto("Ook oud", 7, 12, "teal")));
        await _sut.ReplaceAsync(_org, Request(new AgeGroupDto("  Nieuw  ", 5, 9, "violet")));

        var groups = (await _sut.GetAsync(_org)).Value!.Groups;
        groups.Should().ContainSingle().Which.Should().Be(new AgeGroupDto("Nieuw", 5, 9, "violet"));
        _db.AgeGroups.Count(g => g.OrganizationId == _org).Should().Be(1);
    }

    [Test]
    public async Task Replace_WithEmptyList_ClearsTheGroups()
    {
        await _sut.ReplaceAsync(_org, Request(new AgeGroupDto("Jeugd", 3, 6, "emerald")));
        await _sut.ReplaceAsync(_org, Request());

        (await _sut.GetAsync(_org)).Value!.Groups.Should().BeEmpty();
    }

    [Test]
    public async Task Groups_AreScopedPerOrganization()
    {
        await _sut.ReplaceAsync(_org, Request(new AgeGroupDto("Jeugd", 3, 6, "emerald")));
        await _sut.ReplaceAsync(_otherOrg, Request(new AgeGroupDto("Senioren", 60, null, "cyan")));

        (await _sut.GetAsync(_org)).Value!.Groups.Should().ContainSingle().Which.Name.Should().Be("Jeugd");
        (await _sut.GetAsync(_otherOrg)).Value!.Groups.Should().ContainSingle().Which.Name.Should().Be("Senioren");

        await _sut.ReplaceAsync(_org, Request());
        (await _sut.GetAsync(_otherOrg)).Value!.Groups.Should().HaveCount(1);
    }
}
