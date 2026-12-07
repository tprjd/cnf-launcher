@{
    Rules = @{
        PSUseConsistentIndentation = @{
            Enable = $true
            Kind = 'space'
            IndentationSize = 4
        }
        PSUseConsistentWhitespace = @{
            Enable = $true
            CheckOpenBrace = $true
            CheckOperator = $true
            CheckPipe = $true
            CheckSeparator = $true
            IgnoreAssignmentOperatorInsideHashTable = $true
        }
    }
}
