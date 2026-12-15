using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachOS.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddOrganizationTerms : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ActiveTermsVersionId",
                table: "OrganizationSettings",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AcceptedTermsVersionId",
                table: "Enrollments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "TermsAcceptedAt",
                table: "Enrollments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AcceptedTermsVersionId",
                table: "CampEnrollments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "TermsAcceptedAt",
                table: "CampEnrollments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "OrganizationTermsVersions",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OrganizationId = table.Column<Guid>(type: "uuid", nullable: false),
                    Version = table.Column<int>(type: "integer", nullable: false),
                    Type = table.Column<int>(type: "integer", nullable: false),
                    Url = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    Content = table.Column<string>(type: "text", nullable: true),
                    CreatedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OrganizationTermsVersions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OrganizationTermsVersions_Organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "Organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_OrganizationSettings_ActiveTermsVersionId",
                table: "OrganizationSettings",
                column: "ActiveTermsVersionId");

            migrationBuilder.CreateIndex(
                name: "IX_Enrollments_AcceptedTermsVersionId",
                table: "Enrollments",
                column: "AcceptedTermsVersionId");

            migrationBuilder.CreateIndex(
                name: "IX_CampEnrollments_AcceptedTermsVersionId",
                table: "CampEnrollments",
                column: "AcceptedTermsVersionId");

            migrationBuilder.CreateIndex(
                name: "IX_OrganizationTermsVersions_OrganizationId_Version",
                table: "OrganizationTermsVersions",
                columns: new[] { "OrganizationId", "Version" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_CampEnrollments_OrganizationTermsVersions_AcceptedTermsVers~",
                table: "CampEnrollments",
                column: "AcceptedTermsVersionId",
                principalTable: "OrganizationTermsVersions",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Enrollments_OrganizationTermsVersions_AcceptedTermsVersionId",
                table: "Enrollments",
                column: "AcceptedTermsVersionId",
                principalTable: "OrganizationTermsVersions",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_OrganizationSettings_OrganizationTermsVersions_ActiveTermsV~",
                table: "OrganizationSettings",
                column: "ActiveTermsVersionId",
                principalTable: "OrganizationTermsVersions",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_CampEnrollments_OrganizationTermsVersions_AcceptedTermsVers~",
                table: "CampEnrollments");

            migrationBuilder.DropForeignKey(
                name: "FK_Enrollments_OrganizationTermsVersions_AcceptedTermsVersionId",
                table: "Enrollments");

            migrationBuilder.DropForeignKey(
                name: "FK_OrganizationSettings_OrganizationTermsVersions_ActiveTermsV~",
                table: "OrganizationSettings");

            migrationBuilder.DropTable(
                name: "OrganizationTermsVersions");

            migrationBuilder.DropIndex(
                name: "IX_OrganizationSettings_ActiveTermsVersionId",
                table: "OrganizationSettings");

            migrationBuilder.DropIndex(
                name: "IX_Enrollments_AcceptedTermsVersionId",
                table: "Enrollments");

            migrationBuilder.DropIndex(
                name: "IX_CampEnrollments_AcceptedTermsVersionId",
                table: "CampEnrollments");

            migrationBuilder.DropColumn(
                name: "ActiveTermsVersionId",
                table: "OrganizationSettings");

            migrationBuilder.DropColumn(
                name: "AcceptedTermsVersionId",
                table: "Enrollments");

            migrationBuilder.DropColumn(
                name: "TermsAcceptedAt",
                table: "Enrollments");

            migrationBuilder.DropColumn(
                name: "AcceptedTermsVersionId",
                table: "CampEnrollments");

            migrationBuilder.DropColumn(
                name: "TermsAcceptedAt",
                table: "CampEnrollments");
        }
    }
}
