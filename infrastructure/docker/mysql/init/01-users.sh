#!/bin/sh
# Exécuté une seule fois à la création du volume MySQL (DEVELOPMENT).
# Deux comptes : migrations (DDL) et application (droits restreints, appliqués par apply-sql.mjs).
set -eu
mysql -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE DATABASE IF NOT EXISTS yianen_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'yianen_migrator'@'%' IDENTIFIED BY '${MYSQL_MIGRATOR_PASSWORD}';
GRANT ALL PRIVILEGES ON yianen.* TO 'yianen_migrator'@'%';
GRANT ALL PRIVILEGES ON yianen_shadow.* TO 'yianen_migrator'@'%';
GRANT CREATE, DROP ON *.* TO 'yianen_migrator'@'%';
GRANT GRANT OPTION ON yianen.* TO 'yianen_migrator'@'%';
CREATE USER IF NOT EXISTS 'yianen_app'@'%' IDENTIFIED BY '${MYSQL_APP_PASSWORD}';
FLUSH PRIVILEGES;
SQL
