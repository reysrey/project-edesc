using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace KaizenBoard.Infrastructure.Migrations;

public partial class EnterpriseTypography : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "CustomFont", table: "EnterpriseSettings", type: "text", nullable: true);
        migrationBuilder.AddColumn<string>(
            name: "CustomFontName", table: "EnterpriseSettings", type: "text", nullable: true);
        migrationBuilder.AddColumn<string>(
            name: "TextColor", table: "EnterpriseSettings", type: "text", nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE "EnterpriseSettings" SET "FontFamily" = 'Manrope' WHERE "FontFamily" = 'custom'
            """);
        migrationBuilder.DropColumn(name: "CustomFont", table: "EnterpriseSettings");
        migrationBuilder.DropColumn(name: "CustomFontName", table: "EnterpriseSettings");
        migrationBuilder.DropColumn(name: "TextColor", table: "EnterpriseSettings");
    }
}
