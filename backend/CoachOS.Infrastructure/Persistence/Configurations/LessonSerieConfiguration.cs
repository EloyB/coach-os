using CoachOS.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CoachOS.Infrastructure.Persistence.Configurations;

public class LessonSerieConfiguration : IEntityTypeConfiguration<LessonSerie>
{
    public void Configure(EntityTypeBuilder<LessonSerie> builder)
    {
        builder.HasKey(ls => ls.Id);

        builder.Property(ls => ls.Name)
            .IsRequired()
            .HasMaxLength(200);

        builder.Property(ls => ls.Description)
            .HasMaxLength(5000);

        builder.Property(ls => ls.Price)
            .HasPrecision(10, 2);

        builder.Property(ls => ls.MinAge)
            .HasDefaultValue(3);

        builder.Property(ls => ls.MaxAge)
            .HasDefaultValue(99);

        builder.Property(ls => ls.MinimumAvailableSlots)
            .HasDefaultValue(1);

        builder.Property(ls => ls.PaymentMode)
            .IsRequired()
            .HasDefaultValue(Domain.Enums.PaymentMode.Immediate);

        builder.Property(ls => ls.AllowSoloEnrollment).HasDefaultValue(true);
        builder.Property(ls => ls.AllowGroupEnrollment).HasDefaultValue(true);
        builder.Property(ls => ls.ShowEnrollmentCount).HasDefaultValue(true);
        builder.Property(ls => ls.AcceptOnlinePayment).HasDefaultValue(true);
        builder.Property(ls => ls.AcceptManualPayment).HasDefaultValue(true);

        builder.HasOne(ls => ls.Organization)
            .WithMany(o => o.LessonSeries)
            .HasForeignKey(ls => ls.OrganizationId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(ls => ls.TennisClub)
            .WithMany()
            .HasForeignKey(ls => ls.TennisClubId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(ls => ls.OrganizationId);
        builder.HasIndex(ls => ls.TennisClubId);
    }
}
