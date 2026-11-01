import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Reveal, Row, Status, TextField, Toggle } from '../../kit';
import { isFnosBridgeAvailable } from '../../../../../services/fnosMusicService';
import { useSettingsPage } from '../settingsPageContext';
import { O } from './options';

// src/components/modal/settings/pages/integration/FnosRows.tsx
// The fnOS (飞牛) music rows of the 连接与集成 page, following the Navidrome shape: the switch,
// the server / account / password rows under it, and a status row whose successful test saves the
// connection. Desktop-only: the NAS gateway sends no CORS headers, so the web build cannot reach
// it; the bridge in electron/fnos proxies the JSON API and injects the media cookie.

export const FnosRows: React.FC = () => {
    const { t } = useTranslation();
    const {
        fnosConfigured: configured,
        fnosEnabled: enabled,
        fnosPassword: password,
        fnosProfile: profile,
        fnosTestStatus: testStatus,
        fnosUrl: url,
        fnosUsername: username,
        onClearFnos,
        onToggleFnos,
        setFnosPassword,
        setFnosUrl,
        setFnosUsername,
        testFnosConnection,
    } = useSettingsPage().viewProps.integration.fnos;
    const testing = testStatus === 'testing';
    const bridgeAvailable = isFnosBridgeAvailable();

    const profileLine = configured && profile
        ? [
            profile.trackTotal != null ? t('fnos.trackCount', { count: profile.trackTotal }) : null,
            profile.username || username,
        ].filter(Boolean).join(' · ') || undefined
        : undefined;

    return (
        <>
            <Row option={O.fnos}>
                <Toggle checked={enabled} onChange={onToggleFnos} />
            </Row>
            <Reveal when={enabled}>
                <Row sub option={O.fnosUrl}>
                    <TextField type="url" value={url} onChange={setFnosUrl} placeholder={t('fnos.serverUrlPlaceholder')} />
                </Row>
                <Row sub option={O.fnosUsername}>
                    <TextField value={username} onChange={setFnosUsername} />
                </Row>
                <Row sub option={O.fnosPassword}>
                    <TextField type="password" value={password} onChange={setFnosPassword} placeholder={configured ? '••••••••' : undefined} />
                </Row>
                <Row
                    sub
                    label={testStatus === 'failed'
                        ? <Status tone="error">{t('fnos.connectionFailed')}</Status>
                        : testStatus === 'success'
                            ? <Status tone="ok">{t('fnos.connectionSuccess')}</Status>
                            : configured
                                ? <Status tone="ok">{t('fnos.saved')}</Status>
                                : <Status>{t('fnos.notConfigured')}</Status>}
                    hint={profileLine}
                >
                {configured && <Button onClick={onClearFnos}>{t('fnos.clearSettings')}</Button>}
                <Button
                    variant="primary"
                    onClick={() => void testFnosConnection()}
                    disabled={testing || !bridgeAvailable || !url || !username || !password}
                >
                    {testing ? t('fnos.testing') : t('fnos.testConnection')}
                </Button>
            </Row>
            {!bridgeAvailable && <Row sub notice={t('fnos.desktopOnly')} />}
            </Reveal>
        </>
    );
};

export default FnosRows;
