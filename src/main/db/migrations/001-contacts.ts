import type { Migration } from '../migrate';

const INVISIBLE_AND_SPACE_CODE_POINTS = [
  9, 10, 11, 12, 13, 32, 133, 160, 173, 1564, 4447, 4448, 5760, 6158, 8192, 8193, 8194, 8195, 8196,
  8197, 8198, 8199, 8200, 8201, 8202, 8203, 8204, 8205, 8206, 8207, 8232, 8233, 8234, 8235, 8236,
  8237, 8238, 8239, 8287, 8288, 8289, 8290, 8291, 8292, 10240, 12288, 12644, 65279, 65440,
].join(',');

const CREATE_CONTACTS = `
CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
    CHECK (typeof(name) = 'text')
    CHECK (instr(name, char(0)) = 0)
    CHECK (length(name) <= 100)
    CHECK (length(trim(name, char(${INVISIBLE_AND_SPACE_CODE_POINTS}))) > 0),
  stage TEXT NOT NULL DEFAULT 'lead'
    CHECK (stage IN ('lead', 'contactado', 'negociando', 'cliente', 'ex_cliente', 'perdido')),
  created_on TEXT NOT NULL
    CHECK (typeof(created_on) = 'text')
    CHECK (created_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
    CHECK (date(created_on) IS created_on)
)`;

export const createContacts: Migration = {
  version: 1,
  description: 'tabla de contactos',
  up: (db) => db.exec(CREATE_CONTACTS),
};
