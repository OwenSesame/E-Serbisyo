#Requires -RunAsAdministrator
# Grant the registered operator read and execute rights on this task only.
$ErrorActionPreference = 'Stop'
$scheduler = New-Object -ComObject Schedule.Service
$scheduler.Connect()
$task = $scheduler.GetFolder('\').GetTask('Fortune-Website')
$user = $task.Definition.Principal.UserId
if ($user -match '^S-1-') {
    $sid = [Security.Principal.SecurityIdentifier]::new($user)
} else {
    $sid = [Security.Principal.NTAccount]::new($user).Translate([Security.Principal.SecurityIdentifier])
}
# Some Windows installations place the operator's explicit read ACE after inherited entries.
$acl = [Security.AccessControl.RawSecurityDescriptor]::new($task.GetSecurityDescriptor(4))
$entry = [Security.AccessControl.CommonAce]::new(0,[Security.AccessControl.AceQualifier]::AccessAllowed,0x1200a9,$sid,$false,$null)
$dacl = $acl.DiscretionaryAcl
for ($i=0; $i -lt $dacl.Count; $i++) {
    if ($dacl[$i].SecurityIdentifier -eq $sid -and $dacl[$i].AceType -eq 'AccessAllowed' -and !$dacl[$i].IsInherited) {
        $entry.AccessMask = $entry.AccessMask -bor $dacl[$i].AccessMask
        $dacl.RemoveAce($i)
        break
    }
}
$pos = 0
while ($pos -lt $dacl.Count -and !$dacl[$pos].IsInherited) { $pos++ }
$dacl.InsertAce($pos,$entry)
$task.SetSecurityDescriptor($acl.GetSddlForm([Security.AccessControl.AccessControlSections]::Access),16)
