import { SESSION_FIELD_CLASS_NAME, SESSION_LABEL_CLASS_NAME, SESSION_CONTROL_CLASS_NAME } from './formStyles'
import type { Machine } from '@/types/api'
import { isMachineCapabilitySkewed } from '@hapi/protocol/runnerCapabilities'
import { useTranslation } from '@/lib/use-translation'
import { SelectControl } from '@/components/ui/select-control'

function getMachineTitle(machine: Machine): string {
    if (machine.metadata?.displayName) return machine.metadata.displayName
    if (machine.metadata?.host) return machine.metadata.host
    return machine.id.slice(0, 8)
}

function getMachineOptionLabel(machine: Machine, updateRequiredLabel: string): string {
    const title = getMachineTitle(machine)
    const platform = machine.metadata?.platform ? ` (${machine.metadata.platform})` : ''
    const version = machine.metadata?.happyCliVersion
        ? ` · CLI ${machine.metadata.happyCliVersion}`
        : ''
    const skew = machine.active && isMachineCapabilitySkewed(machine.metadata?.capabilities)
        ? ` · ${updateRequiredLabel}`
        : ''
    return `${title}${platform}${version}${skew}`
}

export function MachineSelector(props: {
    machines: Machine[]
    machineId: string | null
    isLoading?: boolean
    isDisabled: boolean
    onChange: (machineId: string) => void
}) {
    const { t } = useTranslation()

    return (
        <div className={SESSION_FIELD_CLASS_NAME}>
            <label className={SESSION_LABEL_CLASS_NAME}>
                {t('newSession.machine')}
            </label>
            <SelectControl
                value={props.machineId ?? ''}
                onChange={(e) => props.onChange(e.target.value)}
                disabled={props.isDisabled}
                className={SESSION_CONTROL_CLASS_NAME}
            >
                {props.isLoading && (
                    <option value="">{t('loading.machines')}</option>
                )}
                {!props.isLoading && props.machines.length === 0 && (
                    <option value="">{t('misc.noMachines')}</option>
                )}
                {props.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                        {getMachineOptionLabel(m, t('runner.skew.updateRequired'))}
                    </option>
                ))}
            </SelectControl>
        </div>
    )
}
