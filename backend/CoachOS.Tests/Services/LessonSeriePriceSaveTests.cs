using AwesomeAssertions;
using CoachOS.Application.Abstractions;
using CoachOS.Application.LessonSerie.DTOs;
using CoachOS.Application.Pricing;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using CoachOS.Infrastructure.Persistence;
using CoachOS.Infrastructure.Repositories;
using Microsoft.EntityFrameworkCore;
using Moq;
using NUnit.Framework;

using LessonSerieEntity = CoachOS.Domain.Entities.LessonSerie;

namespace CoachOS.Tests.Services;

[TestFixture]
public class LessonSeriePriceSaveTests
{
    private static readonly Guid OrgId = Guid.NewGuid();
    private static readonly Guid SeriesId = Guid.NewGuid();

    private ApplicationDbContext _db = null!;
    private LessonSeriePricingService _sut = null!;
    private Guid _groupId;

    [SetUp]
    public async Task SetUp()
    {
        _db = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options, Mock.Of<ITenantContext>());
        var series = new Mock<ILessonSerieRepository>();
        series.Setup(s => s.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new LessonSerieEntity { Id = SeriesId, OrganizationId = OrgId });
        var unitOfWork = new Mock<IUnitOfWork>();
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => _db.SaveChangesAsync(ct));
        _sut = new LessonSeriePricingService(
            series.Object, new LessonSeriePriceRepository(_db), unitOfWork.Object, new Mock<IRichTextSanitizer>().Object);

        _groupId = (await Save(new LessonSeriePriceRequest { Label = "Groep", TotalPrice = 180 })).Value![0].Id;
        _db.Enrollments.Add(new Enrollment
        {
            OrganizationId = OrgId, LessonSerieId = SeriesId, StudentName = "Lars",
            ContactEmail = "lars@test.local", SelectedPriceOptionId = _groupId,
        });
        await _db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _db.Dispose();

    private Task<Result<List<LessonSeriePriceDto>>> Save(params LessonSeriePriceRequest[] rows)
        => _sut.SavePricesAsync(SeriesId, OrgId, new SaveLessonSeriePricesRequest { Prices = [.. rows] });

    [Test]
    public async Task AddingAnOption_KeepsTheIdOfExistingOptions()
    {
        var result = await Save(
            new LessonSeriePriceRequest { Id = _groupId, Label = "Groep", TotalPrice = 190 },
            new LessonSeriePriceRequest { Label = "Priveles", TotalPrice = 420, SortOrder = 1, IsPublic = false });

        result.Value!.Should().HaveCount(2);
        result.Value![0].Id.Should().Be(_groupId);
        result.Value![0].TotalPrice.Should().Be(190);
        result.Value![1].IsPublic.Should().BeFalse();
    }

    [Test]
    public async Task RemovingAnOptionInUse_WhileOthersRemain_IsRefused()
    {
        var result = await Save(new LessonSeriePriceRequest { Label = "Nieuw", TotalPrice = 100 });

        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _db.LessonSeriePrices.Single().Id.Should().Be(_groupId);
    }

    [Test]
    public async Task ClearingAllOptions_IsAllowed()
    {
        var result = await Save();

        result.IsSuccess.Should().BeTrue();
        _db.LessonSeriePrices.Should().BeEmpty();
    }
}
