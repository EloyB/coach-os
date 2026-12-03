using CoachOS.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace CoachOS.Infrastructure.Persistence.Configurations;

public class OrganizationTermsVersionConfiguration : IEntityTypeConfiguration<OrganizationTermsVersion>
{
    public void Configure(EntityTypeBuilder<OrganizationTermsVersion> builder)
    {
        builder.HasKey(v => v.Id);

        builder.Property(v => v.Type).IsRequired();
        builder.Property(v => v.Url).HasMaxLength(2000);

        builder.HasOne(v => v.Organization)
            .WithMany()
            .HasForeignKey(v => v.OrganizationId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(v => new { v.OrganizationId, v.Version }).IsUnique();
    }
}
