using System.Text.Json;
using KaizenBoard.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace KaizenBoard.Infrastructure.Data.Configurations;

public class EnterpriseSettingsConfiguration : IEntityTypeConfiguration<EnterpriseSettings>
{
    public void Configure(EntityTypeBuilder<EnterpriseSettings> builder)
    {
        builder.Property(s => s.Id).ValueGeneratedNever();
        builder.Property(s => s.Version).IsConcurrencyToken();
        builder.Property(s => s.Fields).HasColumnType("jsonb").HasConversion(
            fields => JsonSerializer.Serialize(fields, JsonSerializerOptions.Web),
            json => JsonSerializer.Deserialize<ProposalFields>(json, JsonSerializerOptions.Web)!);
    }
}
