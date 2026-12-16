using AwesomeAssertions;
using CoachOS.Application.Abstractions;
using CoachOS.Domain.Entities;
using CoachOS.Infrastructure.Email;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class ClubReplyToTests
{
    [TestCase("info@tc-club.be", "info@tc-club.be")]
    [TestCase("  info@tc-club.be ", "info@tc-club.be")]
    [TestCase("", null)]
    [TestCase("geen-adres", null)]
    [TestCase("info@tc-club.be\r\nBcc: x@evil.be", null)]
    public async Task LoadClubReplyTo_ReturnsOnlyAValidClubAddress(string stored, string? expected)
    {
        await using var db = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options,
            new Mock<ITenantContext>().Object);
        var organization = new Organization { Id = Guid.NewGuid(), Name = "TC Test", Email = stored };
        db.Organizations.Add(organization);
        await db.SaveChangesAsync();

        (await EmailOutboxWorker.LoadClubReplyToAsync(db, organization.Id, default)).Should().Be(expected);
        (await EmailOutboxWorker.LoadClubReplyToAsync(db, null, default)).Should().BeNull();
    }
}
