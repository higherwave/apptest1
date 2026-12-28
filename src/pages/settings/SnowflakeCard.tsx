import { useState } from 'react'
import { Button, InlineNotification, Tag } from '@carbon/react'
import { checkSnowflake, friendlyMessage, type Connections } from '../../api/client'
import type { useConnectSnowflake, useDisconnect } from '../../api/hooks'
import { dayText } from '../launch/launchText'
import { ConnectForm, DisconnectModal } from './ConnectionParts'
import styles from './PulseSources.module.scss'

// The workspace's Snowflake, read only: one view of MEASURE, DATE and VALUE that launch measures are read from.
export function SnowflakeCard({ c, loaded, connect, disconnect }: { c?: Connections['snowflake']; loaded: boolean; connect: ReturnType<typeof useConnectSnowflake>; disconnect: ReturnType<typeof useDisconnect> }) {
  const [replacing, setReplacing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(null)
  const [checking, setChecking] = useState(false)
  const connected = !!c?.connected
  const showForm = loaded && (!connected || replacing)
  const check = async () => {
    setChecking(true)
    setChecked(null)
    try {
      const r = await checkSnowflake()
      setChecked(r.ok ? { ok: true, text: `The view reads. ${r.names} measure ${r.names === 1 ? 'name' : 'names'}${r.latest ? `, latest date ${dayText(r.latest)}` : ''}.` } : { ok: false, text: r.error ?? 'It could not be read.' })
    } catch (err) {
      setChecked({ ok: false, text: friendlyMessage(err) })
    } finally {
      setChecking(false)
    }
  }
  return (
    <section className={styles.card} aria-label="Snowflake" data-testid="connect-snowflake-card">
      <h2 className={styles.head}>Snowflake</h2>
      <p className={styles.text}>Read measure values from one view your data team publishes. The app only reads; it cannot change anything.</p>
      {loaded && (
        <div className={styles.top}>
          <Tag size="sm" type={connected ? 'green' : 'gray'}>{connected ? 'Connected' : 'Not connected'}</Tag>
          {connected && <span className={styles.detail} data-testid="snowflake-detail">{c?.view} · {c?.account} · {c?.user}</span>}
        </div>
      )}
      {connected && !!c?.autoLaunches && (
        <p className={styles.text} data-testid="snowflake-schedule">
          {c.autoLaunches} {c.autoLaunches === 1 ? 'launch reads' : 'launches read'} automatically{c.lastScheduled ? ` · last scheduled read ${dayText(c.lastScheduled.on)}${c.lastScheduled.failed ? ', failed' : ''}` : ''}
        </p>
      )}
      {checked && <InlineNotification hideCloseButton lowContrast kind={checked.ok ? 'success' : 'error'} title={checked.ok ? 'Working' : 'Not working'} subtitle={checked.text} data-testid="snowflake-checked" />}
      {connected && (
        <div className={styles.top}>
          <Button kind="tertiary" size="sm" data-testid="check-snowflake" disabled={checking} onClick={() => void check()}>{checking ? 'Checking…' : 'Check again'}</Button>
          <Button kind="ghost" size="sm" data-testid="replace-snowflake" onClick={() => setReplacing((r) => !r)}>{replacing ? 'Cancel' : 'Replace key'}</Button>
          <Button kind="ghost" size="sm" data-testid="disconnect-snowflake" onClick={() => setConfirming(true)}>Disconnect</Button>
        </div>
      )}
      {showForm && (
        <ConnectForm
          kind="snowflake"
          intro={<>Ask your data team for a service user with a key pair, a role that can only read the view, and a small warehouse. The view needs three columns: MEASURE, DATE and VALUE. It is read first, then the key is stored encrypted and never shown again.</>}
          fields={[
            { key: 'account', label: 'Account identifier', placeholder: 'myorg-myaccount', initial: c?.account ?? '' },
            { key: 'user', label: 'Service user', placeholder: 'SIGNAL_READER', initial: c?.user ?? '' },
            { key: 'privateKey', label: 'Private key', secret: true, helper: 'The whole .p8 file, without a passphrase.' },
            { key: 'role', label: 'Role', placeholder: 'SIGNAL_READ_ONLY' },
            { key: 'warehouse', label: 'Warehouse', placeholder: 'REPORTING_XS' },
            { key: 'view', label: 'View', placeholder: 'ANALYTICS.SHARED.MEASURE_VALUES', helper: 'In full: database.schema.view.', initial: c?.view ?? '' },
          ]}
          submitLabel={replacing ? 'Replace key' : 'Test and connect'}
          pending={connect.isPending}
          error={connect.isError ? connect.error : null}
          onSubmit={async (v) => {
            await connect.mutateAsync({ account: v.account, user: v.user, privateKey: v.privateKey, role: v.role, warehouse: v.warehouse, view: v.view })
            setReplacing(false)
            setChecked({ ok: true, text: 'Snowflake accepted the key and the view reads.' })
          }}
        />
      )}
      <DisconnectModal kind="snowflake" name="Snowflake" open={confirming} pending={disconnect.isPending} error={disconnect.isError ? disconnect.error : null} extra="Readings already saved stay." onClose={() => setConfirming(false)} onConfirm={async () => { try { await disconnect.mutateAsync('snowflake'); setConfirming(false); setChecked(null) } catch { /* shown */ } }} />
    </section>
  )
}
