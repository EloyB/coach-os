using CoachOS.Application.Billing;
using System.Reflection;
using CoachOS.Application.Camps;
using CoachOS.Application.Dashboard;
using CoachOS.Application.Enrollments;
using CoachOS.Application.Enrollments.Submit;
using CoachOS.Application.Export;
using CoachOS.Application.LessonReschedule;
using CoachOS.Application.LessonSerie;
using CoachOS.Application.Mappings;
using CoachOS.Application.Onboarding;
using CoachOS.Application.OrganizationSettings;
using CoachOS.Application.AgeGroups;
using CoachOS.Application.OrganizationTerms;
using CoachOS.Application.Payments;
using CoachOS.Application.Planning;
using CoachOS.Application.Privacy;
using CoachOS.Application.RescheduleRequests;
using CoachOS.Application.StandaloneLessons;
using CoachOS.Application.StudentConfirmation;
using CoachOS.Application.Students;
using CoachOS.Application.Subscriptions;
using CoachOS.Application.TennisClubs;
using CoachOS.Application.TrainerAvailabilities;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using CoachOS.Application.Pricing;

namespace CoachOS.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddLocalization();
        services.AddScoped<AccountEmail.IAccountEmailService, AccountEmail.AccountEmailService>();
        services.AddValidatorsFromAssembly(Assembly.GetExecutingAssembly());
        services.AddScoped<ApplicationMapper>();
        services.AddScoped<WebsiteContact.IWebsiteContactService, WebsiteContact.WebsiteContactService>();
        services.AddScoped<WebsiteWaitlist.IWebsiteWaitlistService, WebsiteWaitlist.WebsiteWaitlistService>();

        services.AddScoped<ICampService, CampService>();
        services.AddScoped<ICampEnrollmentService, CampEnrollmentService>();
        services.AddScoped<IDashboardService, DashboardService>();
        services.AddScoped<ILessonSerieService, LessonSerieService>();
        services.AddScoped<ITennisClubService, TennisClubService>();
        services.AddScoped<ITrainerAvailabilityService, TrainerAvailabilityService>();
        services.AddScoped<IEnrollmentService, EnrollmentService>();
        services.AddScoped<IEnrollmentSubmissionService, EnrollmentSubmissionService>();
        services.AddScoped<IPricingService, PricingService>();
        services.AddScoped<ILessonSeriePricingService, LessonSeriePricingService>();
        services.AddScoped<IPlanningService, PlanningService>();
        services.AddScoped<ITrainerPlanningService, TrainerPlanningService>();
        services.AddScoped<ISlotSuggestionService, SlotSuggestionService>();
        services.AddScoped<IAssignmentService, AssignmentService>();
        services.AddScoped<IConfirmationOrchestrationService, ConfirmationOrchestrationService>();
        services.AddScoped<IStudentConfirmationService, StudentConfirmationService>();
        services.AddScoped<IStudentLessonsService, StudentLessonsService>();
        services.AddScoped<IRescheduleRequestService, RescheduleRequestService>();
        services.AddScoped<ILessonRescheduleService, LessonRescheduleService>();
        services.AddScoped<IStandaloneLessonService, StandaloneLessonService>();
        services.AddScoped<IInvitationPublicService, InvitationPublicService>();
        services.AddScoped<IOrganizationSettingsService, OrganizationSettingsService>();
        services.AddScoped<IOrganizationTermsService, OrganizationTermsService>();
        services.AddScoped<IAgeGroupService, AgeGroupService>();
        services.AddScoped<IOnboardingService, OnboardingService>();
        services.AddScoped<IPaymentService, PaymentService>();
        services.AddScoped<ISubscriptionService, SubscriptionService>();
        services.AddScoped<IPlanningExportService, PlanningExportService>();
        services.AddScoped<ICampExportService, CampExportService>();
        services.AddScoped<ISubscriptionAccessService, SubscriptionAccessService>();
        services.AddScoped<IActiveStudentCountService, ActiveStudentCountService>();
        services.AddScoped<IBillingService, BillingService>();
        services.AddScoped<PlayerErasureExecutor>();
        services.AddScoped<IPlayerErasureService, PlayerErasureService>();
        services.AddScoped<IPlayerRetentionService, PlayerRetentionService>();
        services.AddScoped<IPrivacyCleanupService, PrivacyCleanupService>();
        services.AddScoped<IBillingPaymentSyncService, BillingPaymentSyncService>();
        services.AddScoped<IBillingMaintenanceService, BillingMaintenanceService>();
        services.AddScoped<ITrialReminderService, TrialReminderService>();
        services.AddScoped<IClubExportService, ClubExportService>();
        services.AddScoped<IOrganizationOffboardingService, OrganizationOffboardingService>();
        services.AddScoped<IOrganizationRetentionService, OrganizationRetentionService>();

        return services;
    }
}
