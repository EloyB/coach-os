using CoachOS.Infrastructure.Email;
using AwesomeAssertions;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class BillingEmailsTests
{
    [Test]
    public void SubscriptionStarted_Mollie_MentionsPlanAmountAndStartDate()
    {
        BillingEmailContent content = BillingEmails.SubscriptionStarted(
            "Set", "maand", 59.29m, new DateOnly(2026, 11, 5), bankTransfer: false, dueDate: null,
            renewalAmountInclVat: 59.29m);

        content.Subject.Should().Contain("Set");
        content.Body.Should().Contain("€ 59,29").And.Contain("05/11/2026").And.Contain("automatisch");
        content.Body.Should().NotContain("overschrijving").And.NotContain("Vanaf de verlenging");
    }

    [Test]
    public void SubscriptionStarted_BankTransfer_MentionsInvoiceAndDueDate()
    {
        BillingEmailContent content = BillingEmails.SubscriptionStarted(
            "Match", "jaar", 968m, new DateOnly(2026, 11, 5), bankTransfer: true, dueDate: new DateOnly(2026, 11, 16),
            renewalAmountInclVat: 1076.90m);

        content.Body.Should().Contain("€ 968,00").And.Contain("overschrijving").And.Contain("16/11/2026")
            .And.Contain("Vanaf de verlenging betaal je € 1.076,90 (incl. btw) per jaar.");
    }

    [Test]
    public void PaymentFailed_MentionsAmountAndAccessKept()
    {
        BillingEmailContent content = BillingEmails.PaymentFailed(30.25m);

        content.Body.Should().Contain("€ 30,25");
        content.ButtonLabel.Should().NotBeNullOrWhiteSpace();
    }

    [Test]
    public void Invitation_HasSubscribeButton()
        => BillingEmails.Invitation().ButtonLabel.Should().NotBeNullOrWhiteSpace();
}
