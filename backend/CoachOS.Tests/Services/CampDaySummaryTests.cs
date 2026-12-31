using AwesomeAssertions;
using CoachOS.Application.Camps;
using CoachOS.Domain.Entities;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class CampDaySummaryTests
{
    private static readonly CampDay Monday = new() { Id = Guid.NewGuid(), Date = new DateOnly(2027, 1, 11) };
    private static readonly CampDay Tuesday = new() { Id = Guid.NewGuid(), Date = new DateOnly(2027, 1, 12) };
    private static readonly CampDay Wednesday = new() { Id = Guid.NewGuid(), Date = new DateOnly(2027, 1, 13) };

    private static CampEnrollmentDay Pick(CampDay day, bool morning, bool afternoon)
        => new() { CampDayId = day.Id, Morning = morning, Afternoon = afternoon };

    [Test]
    public void Describe_ListsDaysInDateOrderWithTheChosenParts()
    {
        // Bewust in omgekeerde volgorde aangeleverd.
        string text = CampDaySummary.Describe(
            [Pick(Wednesday, true, false), Pick(Tuesday, false, true), Pick(Monday, true, true)],
            [Monday, Tuesday, Wednesday]);

        text.Should().Be("11/01 hele dag; 12/01 namiddag; 13/01 voormiddag");
    }

    [Test]
    public void Describe_SkipsDaysWithoutAPartAndUnknownDays()
    {
        string text = CampDaySummary.Describe(
            [Pick(Monday, false, false), Pick(Tuesday, true, true), new CampEnrollmentDay { CampDayId = Guid.NewGuid(), Morning = true }],
            [Monday, Tuesday]);

        text.Should().Be("12/01 hele dag");
    }

    [Test]
    public void Describe_NoSelection_IsEmpty() => CampDaySummary.Describe([], [Monday]).Should().BeEmpty();
}
