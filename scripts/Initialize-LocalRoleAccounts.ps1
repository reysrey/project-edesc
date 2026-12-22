param(
    [string]$Password,
    [string]$LeaderPassword
)

$ErrorActionPreference = 'Stop'
# This script only provisions development accounts in the repository's local DB.
# It does not add account management endpoints or alter backend source code.
$repositoryPath = Split-Path -Parent $PSScriptRoot
$seedPath = Join-Path $repositoryPath 'backend/src/Infrastructure/Data/ApplicationDbContextInitialiser.cs'
if (-not $Password -or -not $LeaderPassword) {
    $seedSource = Get-Content -Raw -Encoding UTF8 -LiteralPath $seedPath
    $passwordMatch = [regex]::Match($seedSource, 'CreateAsync\(adminUser, "([^"]+)"')
    if (-not $passwordMatch.Success) { throw 'Pass -Password and -LeaderPassword explicitly; local seed password was not found.' }
    if (-not $Password) { $Password = $passwordMatch.Groups[1].Value }
    if (-not $LeaderPassword) { $LeaderPassword = $passwordMatch.Groups[1].Value }
}
$composeProject = docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' kaizenboard-db
if ($LASTEXITCODE -ne 0 -or $composeProject.Trim() -ne 'project-edesc') {
    throw 'Expected local project-edesc PostgreSQL container kaizenboard-db. Start docker compose first.'
}
function Invoke-LocalSql([string]$Sql) {
    $result = $Sql | docker exec -i kaizenboard-db psql -U kaizen -d KaizenBoardDb -qAt -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw 'Local database command failed.' }
    return $result
}
$accounts = @(
    @{ Email = 'employee@localhost'; Name = 'Сотрудник IdeaHub'; Role = 'User'; Label = 'Сотрудник' },
    @{ Email = 'moderator@localhost'; Name = 'Модератор IdeaHub'; Role = 'AdminL2'; Label = 'Модератор' }
)
foreach ($account in $accounts) {
    # Emails and role names below are fixed script-owned fixtures, never user input.
    $email = $account.Email
    $existing = Invoke-LocalSql "SELECT count(*) FROM `"AspNetUsers`" WHERE `"NormalizedEmail`" = upper('$email');"
    if ([int]$existing -eq 0) {
        $usersApi = 'http://localhost:5000/api/Users'
        $departments = Invoke-RestMethod -Uri "$usersApi/registration-departments"
        $it = $departments | Where-Object { $_.name -eq 'IT' } | Select-Object -First 1
        if (-not $it) { throw 'Create the IT department before provisioning local demo accounts.' }
        $body = @{
            email = $email
            password = $Password
            fullName = $account.Name
            position = $account.Label
            departmentId = $it.id
        } | ConvertTo-Json -Compress
        if ($account.Role -eq 'AdminL2') {
            # Registration always grants User. Only the local leader can promote this new fixture.
            $login = @{ email = 'admin@localhost'; password = $LeaderPassword } | ConvertTo-Json -Compress
            Invoke-RestMethod -Uri "$usersApi/login?useSessionCookies=true" -Method Post -ContentType 'application/json' -Body $login -SessionVariable leader | Out-Null
        }
        Invoke-RestMethod -Uri "$usersApi/register" -Method Post -ContentType 'application/json; charset=utf-8' -Body $body | Out-Null
        if ($account.Role -eq 'AdminL2') {
            $directory = Invoke-RestMethod -Uri "$usersApi/directory?search=moderator%40localhost" -WebSession $leader
            $created = $directory.items | Where-Object { $_.email -eq $email }
            if (@($created).Count -ne 1) { throw 'Could not identify the new local moderator.' }
            $assignment = @{ departmentId = $it.id } | ConvertTo-Json -Compress
            Invoke-RestMethod -Uri "$usersApi/$($created.id)/moderator" -WebSession $leader -Method Put -ContentType 'application/json' -Body $assignment | Out-Null
        }
        $state = 'created with supplied/local seed password'
    } else {
        $state = 'already exists; existing password preserved'
    }
    $roleName = $account.Role
    $label = $account.Label
    $otherRoles = Invoke-LocalSql "SELECT count(*) FROM `"AspNetUserRoles`" ur JOIN `"AspNetUsers`" u ON u.`"Id`"=ur.`"UserId`" JOIN `"AspNetRoles`" r ON r.`"Id`"=ur.`"RoleId`" WHERE u.`"NormalizedEmail`"=upper('$email') AND r.`"Name`" <> '$roleName';"
    if ([int]$otherRoles -ne 0) { throw "Fixture $email has another role; no existing permissions were removed. Use a separate local database." }
    $assigned = Invoke-LocalSql "SELECT count(*) FROM `"AspNetUserRoles`" ur JOIN `"AspNetUsers`" u ON u.`"Id`"=ur.`"UserId`" JOIN `"AspNetRoles`" r ON r.`"Id`"=ur.`"RoleId`" WHERE u.`"NormalizedEmail`"=upper('$email') AND r.`"Name`"='$roleName';"
    if ([int]$assigned -ne 1) { throw "Fixture $email lacks $roleName. Check the user directory as the local leader." }
    Write-Output "$email — $label ($roleName): $state"
}
Write-Output 'Leader: use the existing local admin@localhost account (AdminL1). Sign out before testing another account, or use separate browser profiles.'
