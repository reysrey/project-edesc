using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace KaizenBoard.Infrastructure.Migrations;

public partial class EnterpriseSettings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "EnterpriseSettings",
            columns: table => new
            {
                Id = table.Column<int>(type: "integer", nullable: false),
                BrandColor = table.Column<string>(type: "text", nullable: false),
                CompanyName = table.Column<string>(type: "text", nullable: false),
                Currency = table.Column<string>(type: "text", nullable: false),
                Fields = table.Column<string>(type: "jsonb", nullable: false),
                FontFamily = table.Column<string>(type: "text", nullable: false),
                FormHint = table.Column<string>(type: "text", nullable: false),
                Logo = table.Column<string>(type: "text", nullable: true),
                ObjectMode = table.Column<string>(type: "text", nullable: false),
                Pattern = table.Column<string>(type: "text", nullable: true),
                ShortName = table.Column<string>(type: "text", nullable: false),
                SupportContact = table.Column<string>(type: "text", nullable: false),
                SupportEmail = table.Column<string>(type: "text", nullable: false),
                SystemName = table.Column<string>(type: "text", nullable: false),
                TimeZone = table.Column<string>(type: "text", nullable: false),
                WelcomeText = table.Column<string>(type: "text", nullable: false),
                Version = table.Column<Guid>(type: "uuid", nullable: false)
            },
            constraints: table => table.PrimaryKey("PK_EnterpriseSettings", x => x.Id));
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "EnterpriseSettings");
    }
}
