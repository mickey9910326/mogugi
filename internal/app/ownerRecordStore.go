package app

import (
	"database/sql"
	"strconv"
)

// owner_records keeps the last of each savedRecords as JSON, by character id or
// account hash. It is apart from entities and items, which are the item index.
const ownerRecordsSchema = `
CREATE TABLE IF NOT EXISTS owner_records (
  owner TEXT NOT NULL,
  kind  TEXT NOT NULL,
  at    INTEGER NOT NULL,
  data  TEXT NOT NULL,
  PRIMARY KEY (owner, kind)
);
CREATE TABLE IF NOT EXISTS account_characters (
  character_id INTEGER PRIMARY KEY,
  account      TEXT NOT NULL
);
`

type ownerRecord struct {
	owner, kind string
	at          int64
	data        []byte
}

// later runs the job after the ones before it, off the caller's goroutine.
func (s *itemStore) later(job func()) {
	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	s.jobs = append(s.jobs, job)
	if s.idle == nil {
		s.idle = make(chan struct{})
		go s.runJobs(s.idle)
	}
}

func (s *itemStore) runJobs(idle chan struct{}) {
	defer close(idle)
	for {
		s.jobsMu.Lock()
		if len(s.jobs) == 0 {
			s.idle = nil
			s.jobsMu.Unlock()
			return
		}
		job := s.jobs[0]
		s.jobs = s.jobs[1:]
		s.jobsMu.Unlock()
		job()
	}
}

// flush waits for the jobs given to later.
func (s *itemStore) flush() {
	s.jobsMu.Lock()
	idle := s.idle
	s.jobsMu.Unlock()
	if idle != nil {
		<-idle
	}
}

const upsertRecord = `INSERT INTO owner_records (owner, kind, at, data) VALUES (?, ?, ?, ?)
	ON CONFLICT(owner, kind) DO UPDATE SET at=excluded.at, data=excluded.data`

func (s *itemStore) saveRecord(owner, kind string, at int64, data []byte) error {
	_, err := s.db.Exec(upsertRecord, owner, kind, at, string(data))
	return err
}

// importRecords writes all or none, and leaves newer records alone.
func (s *itemStore) importRecords(recs []ownerRecord) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, r := range recs {
		if _, err := tx.Exec(upsertRecord+` WHERE excluded.at >= owner_records.at`, r.owner, r.kind, r.at, string(r.data)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *itemStore) saveAccount(account string, characters []uint64) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM account_characters WHERE account=?`, account); err != nil {
		return err
	}
	for _, id := range characters {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO account_characters (character_id, account) VALUES (?, ?)`, int64(id), account); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// readRecords returns what could be read, also with an error.
func (s *itemStore) readRecords() ([]ownerRecord, map[uint64]string, error) {
	var recs []ownerRecord
	err := s.eachRow(`SELECT owner, kind, at, data FROM owner_records`, func(rows *sql.Rows) error {
		var r ownerRecord
		err := rows.Scan(&r.owner, &r.kind, &r.at, &r.data)
		recs = append(recs, r)
		return err
	})
	accounts := map[uint64]string{}
	if err != nil {
		return nil, accounts, err
	}
	err = s.eachRow(`SELECT character_id, account FROM account_characters`, func(rows *sql.Rows) error {
		var id int64
		var account string
		err := rows.Scan(&id, &account)
		accounts[uint64(id)] = account
		return err
	})
	return recs, accounts, err
}

func (s *itemStore) eachRow(query string, f func(*sql.Rows) error) error {
	rows, err := s.db.Query(query)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := f(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (s *itemStore) readRecord(owner uint64, kind string) (r ownerRecord, err error) {
	err = s.db.QueryRow(`SELECT owner, kind, at, data FROM owner_records WHERE owner=? AND kind=?`,
		strconv.FormatUint(owner, 10), kind).Scan(&r.owner, &r.kind, &r.at, &r.data)
	return r, err
}
