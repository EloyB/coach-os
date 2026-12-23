using AwesomeAssertions;
using CoachOS.Domain.Common;
using NUnit.Framework;

namespace CoachOS.Tests.DomainLogic;

[TestFixture]
public class SlotAgeRulesTests
{
    [TestCase(null, null, 30, true)]
    [TestCase(3, 6, 4, true)]
    [TestCase(3, 6, 3, true)]
    [TestCase(3, 6, 6, true)]
    [TestCase(3, 6, 7, false)]
    [TestCase(3, 6, 2, false)]
    [TestCase(16, null, 15, false)]
    [TestCase(16, null, 60, true)]
    [TestCase(null, 12, 12, true)]
    [TestCase(null, 12, 13, false)]
    public void Fits_UsesInclusiveOptionalBounds(int? min, int? max, int age, bool expected)
        => SlotAgeRules.Fits(min, max, age).Should().Be(expected);

    [Test]
    public void Fits_UnknownAge_NeverBlocks()
        => SlotAgeRules.Fits(3, 6, null).Should().BeTrue();

    [Test]
    public void FitsAll_RequiresEveryMember()
    {
        SlotAgeRules.FitsAll(3, 6, [4, 5, null]).Should().BeTrue();
        SlotAgeRules.FitsAll(3, 6, [4, 35]).Should().BeFalse("een ouder in een groep voor 3 tot 6 jaar past niet");
    }

    [TestCase(null, null, null)]
    [TestCase(3, 6, "3 tot 6 jaar")]
    [TestCase(16, null, "vanaf 16 jaar")]
    [TestCase(null, 12, "tot en met 12 jaar")]
    public void Describe_ReadsNaturally(int? min, int? max, string? expected)
        => SlotAgeRules.Describe(min, max).Should().Be(expected);

    [Test]
    public void Validate_AcceptsBoundsInsideTheSeries()
    {
        SlotAgeRules.Validate(3, 6, seriesMinAge: 3, seriesMaxAge: 99).Should().BeNull();
        SlotAgeRules.Validate(null, null, 3, 99).Should().BeNull();
        SlotAgeRules.Validate(16, null, 3, 99).Should().BeNull();
    }

    [Test]
    public void Validate_RejectsMinAboveMax_Negative_AndWiderThanTheSeries()
    {
        SlotAgeRules.Validate(8, 5, 3, 99)!.Message.Should().Contain("niet hoger zijn dan de maximumleeftijd");
        SlotAgeRules.Validate(-1, 5, 3, 99)!.Message.Should().Contain("negatief");
        SlotAgeRules.Validate(3, 6, 5, 99).Should().BeNull("de minimumleeftijd van een slot mag onder die van de reeks liggen");
        SlotAgeRules.Validate(10, 120, 3, 99)!.Message.Should().Contain("boven de grens van de reeks");
    }
}
