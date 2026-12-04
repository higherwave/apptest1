alter table core.pulse_project_links drop column decided_at;
alter table core.pulse_project_links drop column decided_by;
alter table core.pulse_project_links drop column reason;
alter table core.pulse_project_links drop column strength;
alter table core.pulse_project_links drop column state;
alter table core.pulse_project_links drop column origin;
alter table core.pulse_project_links alter column signal_count drop default;
