using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace KaizenBoard.Infrastructure.Migrations;

public partial class SuggestionRegistrationNumbers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AlterColumn<string>(
            name: "RegistrationNumber", table: "Suggestions",
            type: "character varying(201)", maxLength: 201, nullable: true,
            oldClrType: typeof(string), oldType: "character varying(200)", oldMaxLength: 200, oldNullable: true);

        migrationBuilder.CreateSequence<long>(name: "suggestion_registration_numbers");

        // Старые номера могут быть длиннее bigint. Фиксируем начальное смещение
        // один раз, а уникальность при одновременных подачах обеспечивает nextval.
        migrationBuilder.Sql("""
            DO $migration$
            DECLARE
                previous_max numeric;
            BEGIN
                SELECT coalesce(max(substring("RegistrationNumber"
                    FROM '^[[:space:]]*№?[[:space:]]*([0-9]+)[[:space:]]*$')::numeric), 0)
                INTO previous_max
                FROM "Suggestions";

                EXECUTE format($function$
                    CREATE FUNCTION next_suggestion_registration_number()
                    RETURNS text LANGUAGE sql VOLATILE
                    RETURN (%L::numeric + nextval('suggestion_registration_numbers'))::text
                $function$, previous_max);
            END
            $migration$;

            WITH numbered AS MATERIALIZED (
                SELECT "Id", next_suggestion_registration_number() AS number
                FROM "Suggestions"
                WHERE "Status" <> 0
                  AND ("RegistrationNumber" IS NULL OR "RegistrationNumber" ~ '^[[:space:]]*$')
                ORDER BY "Created", "Id"
            )
            UPDATE "Suggestions" AS s
            SET "RegistrationNumber" = numbered.number
            FROM numbered
            WHERE s."Id" = numbered."Id";
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Не стираем выданные номера и не допускаем обрезки при откате.
        migrationBuilder.Sql("""
            DO $migration$
            BEGIN
                IF EXISTS (SELECT 1 FROM "Suggestions" WHERE length("RegistrationNumber") > 200) THEN
                    RAISE EXCEPTION 'Невозможно сократить поле без потери регистрационных номеров.';
                END IF;
            END
            $migration$;
            DROP FUNCTION next_suggestion_registration_number();
            """);
        migrationBuilder.DropSequence(name: "suggestion_registration_numbers");
        migrationBuilder.AlterColumn<string>(
            name: "RegistrationNumber", table: "Suggestions",
            type: "character varying(200)", maxLength: 200, nullable: true,
            oldClrType: typeof(string), oldType: "character varying(201)", oldMaxLength: 201, oldNullable: true);
    }
}
