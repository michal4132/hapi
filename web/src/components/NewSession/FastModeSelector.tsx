import { SESSION_FIELD_CLASS_NAME, SESSION_LABEL_CLASS_NAME, SESSION_CONTROL_CLASS_NAME } from './formStyles'
import { useTranslation } from '@/lib/use-translation'
import type { NewSessionServiceTier } from './types'
import { SelectControl } from '@/components/ui/select-control'

export type { NewSessionServiceTier }

export function FastModeSelector(props: {
    visible: boolean
    value: NewSessionServiceTier
    isDisabled: boolean
    onChange: (value: NewSessionServiceTier) => void
}) {
    const { t } = useTranslation()

    if (!props.visible) {
        return null
    }

    return (
        <div className={SESSION_FIELD_CLASS_NAME}>
            <label className={SESSION_LABEL_CLASS_NAME}>
                {t('newSession.fastMode')}{' '}
                <span className="font-normal">({t('newSession.model.optional')})</span>
            </label>
            <SelectControl
                aria-label={t('newSession.fastMode')}
                value={props.value}
                onChange={(e) => props.onChange(e.target.value as NewSessionServiceTier)}
                disabled={props.isDisabled}
                className={SESSION_CONTROL_CLASS_NAME}
            >
                <option value="standard">{t('misc.fastModeStandard')}</option>
                <option value="fast">{t('misc.fastModeFast')}</option>
            </SelectControl>
        </div>
    )
}
