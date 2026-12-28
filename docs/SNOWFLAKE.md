# Reading launch measures from Snowflake

For the data team. The app reads **one view**, read only, and sends Snowflake only the measure names and the launch date it is asking about.

## The view

Three columns, with these names: `MEASURE` (the measure's code such as `M-1001`, or your own name for it), `DATE` (a date) and `VALUE` (a number or short text). One row
per measure per day. Each measure in the app has a "Name in Snowflake", which starts as its code.

```sql
create view analytics.shared.measure_values as
select measure_name as measure, measured_on as date, measured_value as value
from analytics.reporting.product_measures;
```

## When it reads

When a person presses "Read from Snowflake" on a launch, and on a schedule for a launch an editor has switched it on for: every Monday and on days 30, 60 and 90
after the go, until day 180. Scheduled reads come from the hourly job (`.github/workflows/reminders.yml`), from 12:00 UTC. A failed read is tried again the next
day; two in a row are reported.

## A user that can only read it

```sql
create role signal_read_only;
grant usage on database analytics to role signal_read_only;
grant usage on schema analytics.shared to role signal_read_only;
grant select on view analytics.shared.measure_values to role signal_read_only;
grant usage on warehouse reporting_xs to role signal_read_only;
create user signal_reader type = service default_role = signal_read_only;
grant role signal_read_only to user signal_reader;
```

## The key

Sign-in is by key pair only (RSA, PKCS#8, no passphrase):

```sh
openssl genrsa 2048 | openssl pkcs8 -topk8 -nocrypt -out signal_reader.p8
openssl rsa -in signal_reader.p8 -pubout
```

Set the public key on the user (the body of the output, without the BEGIN and END lines): `alter user signal_reader set rsa_public_key = 'MIIB...';`
An owner pastes the private key file in Settings, Apps, General. It is stored encrypted and not shown again; delete your copy.

## If it does not connect

- **A network policy** that allows only named addresses will refuse the app unless its address is allowed. A hosted deployment may have no fixed address.
- **Refused sign-in:** check the account identifier (`orgname-accountname`), the user, the role, and that the public key is on the user.
