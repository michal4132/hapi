import { SESSION_FIELD_CLASS_NAME, SESSION_LABEL_CLASS_NAME, SESSION_CONTROL_CLASS_NAME } from './formStyles'
import { getCodexCollaborationModeOptions, type CodexCollaborationMode } from '@hapi/protocol'
import { useTranslation } from '@/lib/use-translation'
import type { AgentType } from './types'
import { SelectControl } from '@/components/ui/select-control'

export function CollaborationModeSelector(props: {
    agent: AgentType
    value: CodexCollaborationMode
    isDisabled: boolean
    onChange: (value: CodexCollaborationMode) => void
}) {
    const { t } = useTranslation()

    if (props.agent !== 'codex') {
        return null
    }

    return (
        <div className={SESSION_FIELD_CLASS_NAME}>
            <label className={SESSION_LABEL_CLASS_NAME}>
                {t('newSession.collaborationMode')}{' '}
                <span className="font-normal">({t('newSession.model.optional')})</span>
            </label>
            <SelectControl
                value={props.value}
                onChange={(e) => props.onChange(e.target.value as CodexCollaborationMode)}
                disabled={props.isDisabled}
                className={SESSION_CONTROL_CLASS_NAME}
            >
                {getCodexCollaborationModeOptions().map((option) => (
                    <option key={option.mode} value={option.mode}>
                        {option.label}
                    </option>
                ))}
            </SelectControl>
        </div>
    )
}
