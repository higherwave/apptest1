drop index delivery.launch_measures_code;
alter table delivery.launch_measures drop column code;
drop sequence delivery.measure_code;
