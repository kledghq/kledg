import { describe, expect, it } from 'vitest'
import { employeesOfYear1447 } from '../cfe-employees'

describe('the employees of the 1447-C (renvois 2 and 6, cfe1447EmployeeCount)', () => {
  it('counts one a full-time contract of the whole year, the others their days times their working time over the year', () => {
    expect(employeesOfYear1447(2026, 2026, [])).toBe(0)
    expect(employeesOfYear1447(2026, 2026, [{ startDate: '2024-03-01', endDate: null, workingTimeShare: 1 }])).toBe(1)
    // Hired on 1 October: 92 days of 365
    expect(employeesOfYear1447(2026, 2026, [{ startDate: '2026-10-01', endDate: null, workingTimeShare: 1 }])).toBe(0.25)
    // Part time all year: half an employee
    expect(employeesOfYear1447(2026, 2026, [{ startDate: '2025-01-01', endDate: null, workingTimeShare: 0.5 }])).toBe(0.5)
    // Left on 30 June 2026: 181 days
    expect(employeesOfYear1447(2026, 2026, [{ startDate: '2020-01-01', endDate: '2026-06-30', workingTimeShare: 1 }])).toBe(0.5)
    // A contract that ended before the year counts nothing
    expect(employeesOfYear1447(2026, 2026, [{ startDate: '2020-01-01', endDate: '2025-12-31', workingTimeShare: 1 }, { startDate: '2024-01-01', endDate: null, workingTimeShare: 1 }])).toBe(1)
  })

  it('reads the nearest millésime @kledg/law holds', () => {
    expect(employeesOfYear1447(2027, 2027, [{ startDate: '2027-07-02', endDate: null, workingTimeShare: 1 }])).toBe(0.5)
  })
})
