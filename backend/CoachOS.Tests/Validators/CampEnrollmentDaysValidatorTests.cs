using CoachOS.Application.Camps.DTOs;
using CoachOS.Application.Camps.Validators;
using AwesomeAssertions;
using NUnit.Framework;

namespace CoachOS.Tests.Validators;

[TestFixture]
public class CampEnrollmentDaysValidatorTests
{
    [Test]
    public void Manual_WithoutDays_Fails()
        => new CreateManualCampEnrollmentRequestValidator(TimeProvider.System)
            .Validate(new CreateManualCampEnrollmentRequest { ParticipantName = "Emma", ParticipantEmail = "e@x.be" })
            .Errors.Should().Contain(e => e.ErrorMessage == "Kies minstens één dag");

    [Test]
    public void Update_WithoutDays_Fails()
        => new UpdateCampEnrollmentRequestValidator(TimeProvider.System)
            .Validate(new UpdateCampEnrollmentRequest { ParticipantName = "Emma", ParticipantEmail = "e@x.be" })
            .Errors.Should().Contain(e => e.ErrorMessage == "Kies minstens één dag");

    [Test]
    public void Manual_WithDays_Passes()
        => new CreateManualCampEnrollmentRequestValidator(TimeProvider.System)
            .Validate(new CreateManualCampEnrollmentRequest
            {
                ParticipantName = "Emma", ParticipantEmail = "e@x.be", ParticipantPhone = "0470123456",
                DateOfBirth = "2015-05-05", Days = [new CampDaySelectionDto(Guid.NewGuid(), true, true)],
            }).IsValid.Should().BeTrue();
}
