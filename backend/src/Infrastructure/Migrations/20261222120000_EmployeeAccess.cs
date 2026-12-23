using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace KaizenBoard.Infrastructure.Migrations;

public partial class EmployeeAccess : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(
            name: "IsBlocked", table: "AspNetUsers", type: "boolean",
            nullable: false, defaultValue: false);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "IsBlocked", table: "AspNetUsers");
    }
}
