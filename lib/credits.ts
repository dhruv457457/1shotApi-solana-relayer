import {DatabaseSync} from 'node:sqlite'
import { CreditBalance } from '@/types/types'
const db =new DatabaseSync('credits.sqlite')

db.exec(
    'CREATE TABLE IF NOT EXISTS credits ( id INTEGER PRIMARY KEY, balance INTEGER NOT NULL CHECK (balance >=0) ); INSERT OR IGNORE INTO credits (id,balance) VALUES (1,9);')

export function getCredit(){
    return db.prepare('SELECT balance FROM credits WHERE id=1').get() as CreditBalance
}


export function spendCredit(){
    return db.prepare('UPDATE credits SET balance= balance -1 where id =1 AND balance >0 RETURNING balance ').get() as CreditBalance | undefined
}