using AwesomeAssertions;
using CoachOS.Application.OrganizationTerms;
using CoachOS.Application.OrganizationTerms.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using CoachOS.Infrastructure.Repositories;
using CoachOS.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class OrganizationTermsServiceTests
{
    private ApplicationDbContext _db = null!;
    private OrganizationTermsService _sut = null!;
    private OrganizationTermsRepository _terms = null!;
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
        _terms = new OrganizationTermsRepository(_db);
        _sut = new OrganizationTermsService(
            _terms, new OrganizationSettingsRepository(_db), new OrganizationRepository(_db),
            new RichTextSanitizer(), unitOfWork.Object);
    }

    private sealed class NoTenantContext : CoachOS.Application.Abstractions.ITenantContext
    {
        public Guid OrganizationId => Guid.Empty;
        public Guid UserId => Guid.Empty;
        public bool IsAuthenticated => false;
    }

    [TearDown]
    public void TearDown() => _db.Dispose();

    private async Task<OrganizationTermsDto> Save(string type, string value) =>
        (await _sut.SaveAsync(_org, Guid.NewGuid(), new SaveOrganizationTermsRequest(
            type, type == "link" ? value : null, type == "text" ? value : null))).Value!;

    [Test]
    public async Task Save_EachChangeAddsVersion_UnchangedDoesNot_OldOnesStay()
    {
        await Save("text", "<p>Een</p>");
        await Save("text", "<p>Een</p>");
        OrganizationTermsDto result = await Save("link", "https://club.be/voorwaarden");

        result.Versions.Select(v => v.Version).Should().Equal(2, 1);
        result.Versions[1].Content.Should().Be("<p>Een</p>");
        result.ActiveVersionId.Should().Be(result.Versions[0].Id);
        (await _terms.GetActiveAsync(_org))!.Url.Should().Be("https://club.be/voorwaarden");
        (await _terms.GetActiveAsync(_otherOrg)).Should().BeNull();
        (await _sut.GetAsync(_otherOrg)).Value!.Versions.Should().BeEmpty();
    }

    [Test]
    public async Task Deactivate_KeepsHistory()
    {
        await Save("text", "<p>Een</p>");

        OrganizationTermsDto result = (await _sut.DeactivateAsync(_org)).Value!;

        result.ActiveVersionId.Should().BeNull();
        result.Versions.Should().ContainSingle();
        (await _terms.GetActiveAsync(_org)).Should().BeNull();
    }

    [Test]
    public async Task Save_SanitizesText()
    {
        OrganizationTermsDto result = await Save("text",
            "<h1>Titel</h1><p onclick=\"x()\"><strong>vet</strong> <a href=\"javascript:alert(1)\">a</a> " +
            "<a href=\"https://club.be\">b</a></p><script>alert(1)</script><img src=x onerror=alert(1)>");

        result.Versions[0].Content.Should().Be(
            "Titel<p><strong>vet</strong> <a>a</a> <a href=\"https://club.be\">b</a></p>");
    }

    [Test]
    public async Task Save_KeepsTheStartNumberOfAList()
    {
        OrganizationTermsDto result = await Save("text", "<ol start=\"3\"><li><p>Annuleren</p></li></ol>");

        result.Versions[0].Content.Should().Be("<ol start=\"3\"><li><p>Annuleren</p></li></ol>");
    }

    [Test]
    public async Task Save_TextThatIsEmptyAfterSanitizing_IsRefused()
    {
        var result = await _sut.SaveAsync(_org, Guid.NewGuid(),
            new SaveOrganizationTermsRequest("text", null, "<p> </p><script>x</script>"));

        result.IsSuccess.Should().BeFalse();
        _db.OrganizationTermsVersions.Should().BeEmpty();
    }
}
