using AwesomeAssertions;
using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Application.AgeGroups.Validators;
using NUnit.Framework;

namespace CoachOS.Tests.Validators;

[TestFixture]
public class SaveAgeGroupsRequestValidatorTests
{
    private readonly SaveAgeGroupsRequestValidator _sut = new();

    private static AgeGroupDto Group(string name = "Jeugd", int? min = 3, int? max = 6, string color = "emerald") =>
        new(name, min, max, color);

    private static string? FirstError(params AgeGroupDto[] groups) =>
        new SaveAgeGroupsRequestValidator().Validate(new SaveAgeGroupsRequest([.. groups])).Errors.FirstOrDefault()?.ErrorMessage;

    [Test]
    public void EmptyList_IsValid_AndMeansDefaults() =>
        _sut.Validate(new SaveAgeGroupsRequest([])).IsValid.Should().BeTrue();

    [Test]
    public void ValidGroups_Pass() =>
        _sut.Validate(new SaveAgeGroupsRequest([Group(), Group("Tieners", 13, 17, "pink"), Group("Volwassenen", 18, null, "indigo"), Group("Tot 12", null, 12, "teal")]))
            .IsValid.Should().BeTrue();

    [Test]
    public void NameIsRequired() => FirstError(Group(name: " ")).Should().Be("Geef de groep een naam.");

    [Test]
    public void NameHasMaxLength() => FirstError(Group(name: new string('a', 41))).Should().Be("De naam is te lang.");

    [Test]
    public void AtLeastOneAgeIsRequired() => FirstError(Group(min: null, max: null)).Should().Be("Vul minstens één leeftijd in.");

    [Test]
    public void MinMayNotExceedMax() => FirstError(Group(min: 9, max: 7)).Should().Be("Vanaf mag niet hoger zijn dan tot en met.");

    [Test]
    public void EqualMinAndMax_IsAllowed() => FirstError(Group(min: 6, max: 6)).Should().BeNull();

    [TestCase(-1, null)]
    [TestCase(null, 100)]
    public void AgesStayBetween0And99(int? min, int? max) => FirstError(Group(min: min, max: max)).Should().Be("Kies een leeftijd tussen 0 en 99.");

    [Test]
    public void ColorMustBeFromTheList() => FirstError(Group(color: "orange")).Should().Be("Kies een kleur uit de lijst.");

    [Test]
    public void NamesMustBeUnique_IgnoringCaseAndSpaces() =>
        FirstError(Group("Jeugd", 3, 6), Group(" jeugd ", 7, 12)).Should().Be("Elke leeftijdsgroep heeft een eigen naam.");

    [Test]
    public void TwoGroupsMayNotShareTheSameAges() =>
        FirstError(Group("Kleuters", 3, 6), Group("Jeugd", 3, 6)).Should().Be("Twee leeftijdsgroepen kunnen niet dezelfde leeftijden hebben.");

    [Test]
    public void AtMost12Groups()
    {
        AgeGroupDto[] groups = Enumerable.Range(0, 13).Select(i => Group($"G{i}", i, i + 1)).ToArray();
        FirstError(groups).Should().Be("Je kunt maximaal 12 leeftijdsgroepen maken.");
    }
}
