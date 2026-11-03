import { SESSION_FIELD_CLASS_NAME, SESSION_LABEL_CLASS_NAME } from './formStyles'
import { getCopilotAgentModeOptions, type CopilotAgentMode } from '@hapi/protocol'
import { useTranslation } from '@/lib/use-translation'
import type { AgentType } from './types'

export function CopilotAgentModeSelector(props: {
    agent: AgentType
    value: CopilotAgentMode
    isDisabled: boolean
    onChange: (value: CopilotAgentMode) => void
}) {
    const { t } = useTranslation()

    if (props.agent !== 'copilot') {
        return null
    }

    return (
        <div className={SESSION_FIELD_CLASS_NAME}>
            <label className={SESSION_LABEL_CLASS_NAME}>
                {t('newSession.copilotAgentMode')}
            </label>
            <select
                value={props.value}
                onChange={(event) => props.onChange(event.target.value as CopilotAgentMode)}
                disabled={props.isDisabled}
                className="w-full rounded-lg border border-[var(--app-divider)] bg-[var(--app-bg)] px-3 py-2 text-sm text-[var(--app-text)] focus:outline-none focus:ring-2 focus:ring-[var(--app-link)] disabled:opacity-50"
            >
                {getCopilotAgentModeOptions().map((option) => (
                    <option key={option.mode} value={option.mode}>
                        {option.label}
                    </option>
                ))}
            </select>
        </div>
    )
}
