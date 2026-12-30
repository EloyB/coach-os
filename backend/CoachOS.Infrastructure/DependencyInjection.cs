using CoachOS.Application.Abstractions;
using CoachOS.Application.Auth;
using CoachOS.Application.Configuration;
using CoachOS.Application.Export;
using CoachOS.Application.MollieConnect;
using CoachOS.Application.StudentAuth;
using CoachOS.Application.SuperAdmin;
using CoachOS.Application.Trainers;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Email;
using CoachOS.Infrastructure.Export;
using CoachOS.Infrastructure.Identity;
using CoachOS.Infrastructure.Invoicing;
using CoachOS.Infrastructure.Mollie;
using CoachOS.Infrastructure.Vat;
using CoachOS.Infrastructure.MultiTenancy;
using CoachOS.Infrastructure.Persistence;
using CoachOS.Infrastructure.Privacy;
using CoachOS.Infrastructure.Repositories;
using CoachOS.Infrastructure.Security;
using CoachOS.Infrastructure.Subscriptions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace CoachOS.Infrastructure;

/// <summary>
/// DI registratie voor de Infrastructure laag.
/// </summary>
public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        // Scaleway Secret Manager pushes the connection string as
        // "DatabaseSettings__ConnectionString" (literal). Local dev uses
        // ConnectionStrings:DefaultConnection in appsettings.
        var connectionString = configuration["DatabaseSettings__ConnectionString"]
                               ?? configuration.GetConnectionString("DefaultConnection")
                               ?? throw new InvalidOperationException(
                                   "No DB connection string configured (DatabaseSettings__ConnectionString or ConnectionStrings:DefaultConnection).");

        services.AddDbContext<ApplicationDbContext>(options =>
            options.UseNpgsql(
                connectionString,
                npgsql => npgsql.MigrationsAssembly(typeof(ApplicationDbContext).Assembly.FullName)));

        services.AddIdentityCore<ApplicationUser>(options =>
            {
                options.Password.RequireDigit = true;
                options.Password.RequiredLength = 8;
                options.Password.RequireUppercase = true;
                options.Password.RequireNonAlphanumeric = false;
                options.User.RequireUniqueEmail = true;
                options.Tokens.ChangeEmailTokenProvider = "AccountEmailChange";
            })
            .AddRoles<IdentityRole<Guid>>()
            .AddEntityFrameworkStores<ApplicationDbContext>()
            .AddDefaultTokenProviders()
            .AddTokenProvider<AccountEmailTokenProvider>("AccountEmailChange");

        services.Configure<EmailOptions>(configuration.GetSection(EmailOptions.Section));
        services.Configure<AppOptions>(configuration.GetSection(AppOptions.Section));
        services.Configure<MollieOptions>(configuration.GetSection(MollieOptions.Section));
        services.Configure<MollieBillingOptions>(configuration.GetSection(MollieBillingOptions.Section));
        services.Configure<BillitOptions>(configuration.GetSection(BillitOptions.Section));
        services.Configure<RegistrationOptions>(configuration.GetSection(RegistrationOptions.Section));
        services.Configure<BillingOptions>(configuration.GetSection(BillingOptions.Section));
        services.Configure<SuperAdminOptions>(configuration.GetSection(SuperAdminOptions.Section));
        services.Configure<WebsiteOptions>(configuration.GetSection(WebsiteOptions.Section));

        // TimeProvider is in .NET 8+ ingebouwd; testen kunnen FakeTimeProvider injecteren.
        services.AddSingleton(TimeProvider.System);

        // DataProtection sleutels persisteren naar disk zodat container-restarts
        // bestaande versleutelde Mollie tokens niet onleesbaar maken. Path is
        // configureerbaar via DataProtection:KeyDirectory; default is een vaste
        // map die in productie via een persistent volume gemount moet worden.
        string keyDirectory = configuration["DataProtection:KeyDirectory"]
                              ?? configuration["DataProtection__KeyDirectory"]
                              ?? Path.Combine(Path.GetTempPath(), "coachos-data-protection-keys");
        Directory.CreateDirectory(keyDirectory);
        services.AddDataProtection()
            .SetApplicationName("CoachOS")
            .PersistKeysToFileSystem(new DirectoryInfo(keyDirectory));

        services.AddHttpClient<IMollieClient, MollieClient>();
        services.AddScoped<ITokenProtector, DataProtectionTokenProtector>();
        services.AddScoped<IMollieConnectService, MollieConnectService>();

        // Platform-billing client: echte Mollie-client zodra er een API-key is,
        // anders een fake zodat de flow zonder key gebouwd en getest kan worden.
        string billingApiKey = configuration[$"{MollieBillingOptions.Section}:ApiKey"]
                               ?? configuration[$"{MollieBillingOptions.Section}__ApiKey"]
                               ?? string.Empty;
        if (string.IsNullOrWhiteSpace(billingApiKey))
        {
            // Singleton: de fake houdt zijn betalingen in het geheugen bij.
            services.AddSingleton<FakeBillingMollieClient>();
            services.AddSingleton<IBillingMollieClient>(sp => sp.GetRequiredService<FakeBillingMollieClient>());
        }
        else
        {
            services.AddHttpClient<IBillingMollieClient, BillingMollieClient>();
        }

        // Facturatie: echte Billit-client zodra key en bedrijf ingevuld zijn, anders een fake
        // met oplopende nummers (IsConfigured = false: self-service blijft dan uit).
        string billitApiKey = configuration[$"{BillitOptions.Section}:ApiKey"]
                              ?? configuration[$"{BillitOptions.Section}__ApiKey"]
                              ?? string.Empty;
        string billitPartyId = configuration[$"{BillitOptions.Section}:PartyId"]
                               ?? configuration[$"{BillitOptions.Section}__PartyId"]
                               ?? string.Empty;
        if (string.IsNullOrWhiteSpace(billitApiKey) || string.IsNullOrWhiteSpace(billitPartyId))
        {
            services.AddSingleton<IInvoicingService, FakeInvoicingService>();
        }
        else
        {
            services.AddHttpClient<IInvoicingService, BillitInvoicingService>();
        }
        services.AddHttpClient<IVatNumberValidator, ViesVatNumberValidator>();

        services.AddScoped<TenantContext>();
        services.AddScoped<ITenantContext>(sp => sp.GetRequiredService<TenantContext>());

        services.AddScoped<TokenService>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<CoachOS.Application.AccountEmail.IAccountEmailIdentity, AccountEmailIdentity>();
        services.AddScoped<ISuperAdminService, SuperAdminService>();
        services.AddHostedService<SuperAdminBootstrapHostedService>();
        services.AddScoped<ITrainerService, TrainerService>();
        services.AddScoped<IUserLookupService, UserLookupService>();
        services.AddSingleton<IMjmlTemplateRenderer, MjmlTemplateRenderer>();
        // De applicatie verstuurt geen mail zelf: IEmailService zet elke mail in de outbox,
        // de EmailOutboxWorker levert hem af via de SMTP-EmailService (met nieuwe pogingen).
        services.AddScoped<EmailService>();
        services.AddScoped<EmailOrganizationContext>();
        services.AddScoped<IEmailOrganizationContext>(sp => sp.GetRequiredService<EmailOrganizationContext>());
        services.AddScoped<IEmailOutboxWriter, EmailOutboxWriter>();
        services.AddScoped<IEmailService, OutboxEmailService>();
        services.AddScoped<IOrganizationDeletionNoticeStatus, OrganizationDeletionNoticeStatus>();
        services.AddSingleton<IPlanningWorkbookBuilder, ClosedXmlPlanningWorkbookBuilder>();
        services.AddSingleton<ICampWorkbookBuilder, ClosedXmlCampWorkbookBuilder>();
        services.AddScoped<IUnitOfWork, UnitOfWork>();
        services.AddScoped<ILessonSerieRepository, LessonSerieRepository>();
        services.AddScoped<ILessonRepository, LessonRepository>();
        services.AddScoped<ITennisClubRepository, TennisClubRepository>();
        services.AddScoped<IEnrollmentRepository, EnrollmentRepository>();
        services.AddScoped<ILessonSeriePriceRepository, LessonSeriePriceRepository>();
        services.AddScoped<IEnrollmentFormRepository, EnrollmentFormRepository>();
        services.AddScoped<IEnrollmentGroupRepository, EnrollmentGroupRepository>();
        services.AddScoped<ITimeSlotPreferenceRepository, TimeSlotPreferenceRepository>();
        services.AddScoped<IEmailOutboxRepository, EmailOutboxRepository>();
        services.AddScoped<IWebsiteContactRepository, WebsiteContactRepository>();
        services.AddScoped<IWebsiteWaitlistRepository, WebsiteWaitlistRepository>();
        services.AddHostedService<EmailOutboxWorker>();
        services.AddHostedService<WebsiteWaitlistMailWorker>();
        services.AddScoped<ITrainerAvailabilityRepository, TrainerAvailabilityRepository>();
        services.AddScoped<IScheduleAssignmentRepository, ScheduleAssignmentRepository>();
        services.AddScoped<IAssignmentConfirmationTokenRepository, AssignmentConfirmationTokenRepository>();
        services.AddScoped<IPaymentRepository, PaymentRepository>();
        services.AddScoped<ISubscriptionRepository, SubscriptionRepository>();
        services.AddScoped<ISubscriptionPaymentRepository, SubscriptionPaymentRepository>();
        services.AddScoped<IBillingProfileRepository, BillingProfileRepository>();
        services.AddScoped<IActiveStudentCounter, ActiveStudentCounter>();
        services.AddScoped<IOrganizationRepository, OrganizationRepository>();
        services.AddScoped<IOrganizationExportRepository, OrganizationExportRepository>();
        services.AddScoped<IOrganizationOffboardingRepository, OrganizationOffboardingRepository>();
        services.AddScoped<IMagicLinkTokenRepository, MagicLinkTokenRepository>();
        services.AddScoped<IStudentMagicLinkService, StudentMagicLinkService>();
        services.AddScoped<IRescheduleRequestRepository, RescheduleRequestRepository>();
        services.AddScoped<ILessonInvitationRepository, LessonInvitationRepository>();
        services.AddScoped<IOrganizationSettingsRepository, OrganizationSettingsRepository>();
        services.AddScoped<IOrganizationTermsRepository, OrganizationTermsRepository>();
        services.AddScoped<IAgeGroupRepository, AgeGroupRepository>();
        services.AddSingleton<IRichTextSanitizer, RichTextSanitizer>();
        services.AddScoped<IMollieConnectionRepository, MollieConnectionRepository>();
        services.AddScoped<IOAuthStateRepository, OAuthStateRepository>();
        services.AddHostedService<TrialReminderWorker>();
        services.AddHostedService<CoachOS.Infrastructure.Billing.BillingWorker>();
        services.AddScoped<ICampRepository, CampRepository>();
        services.AddScoped<ICampEnrollmentRepository, CampEnrollmentRepository>();
        services.AddScoped<ICampEnrollmentFormRepository, CampEnrollmentFormRepository>();

        // Spelerverwijdering (#261). De retentiejob staat standaard uit en is dry-run.
        services.AddScoped<IPlayerErasureRepository, PlayerErasureRepository>();
        services.AddScoped<IPrivacyCleanupRepository, PrivacyCleanupRepository>();
        services.Configure<PlayerRetentionOptions>(configuration.GetSection(PlayerRetentionOptions.Section));
        services.AddHostedService<PlayerRetentionWorker>();

        // Organisatie verwijderen na de bewaartermijn (#262). Standaard uit en dry-run.
        services.Configure<OrganizationRetentionOptions>(configuration.GetSection(OrganizationRetentionOptions.Section));
        services.AddHostedService<OrganizationRetentionWorker>();

        return services;
    }
}
