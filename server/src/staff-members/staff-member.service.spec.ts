import { StaffMemberService } from './staff-member.service';

const createQueryBuilder = () => ({
  orderBy: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  take: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  orWhere: jest.fn().mockReturnThis(),
  leftJoinAndSelect: jest.fn().mockReturnThis(),
  leftJoin: jest.fn().mockReturnThis(),
  addSelect: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  execute: jest.fn(async () => ({ affected: 1 })),
  getMany: jest.fn(async () => []),
  getManyAndCount: jest.fn(async () => [[{ id: '1', employee_code: 'NV001', full_name: 'Sample', base_salary: '8000000' }], 1]),
  getOne: jest.fn(async () => null),
});

const createStaffRepository = () => {
  const qb = createQueryBuilder();
  return {
    query: jest.fn(async () => [{ staff_member_id: '1', employee_code: 'HN023' }]),
    findOneByOrFail: jest.fn(async () => ({ id: '1', employee_code: 'HN023', password_hash: null })),
    manager: {
      getRepository: jest.fn(() => ({ findOne: jest.fn(async () => ({ id: '1', code: 'HAN' })) })),
    },
    create: jest.fn((payload) => payload),
    save: jest.fn(async (payload) => ({ id: '1', ...payload })),
    findOne: jest.fn(async ({ where }: any) => (where.id === 'missing' ? null : {
      id: where.id,
      employee_code: 'HCM001',
      hub_id: '2',
      full_name: 'Sample',
      phone: '0900000000',
      department_id: '10',
      employment_status: 'ACTIVE',
    })),
    createQueryBuilder: jest.fn(() => qb),
  };
};

const createDepartmentRepository = () => ({
  create: jest.fn((payload) => payload),
  save: jest.fn(async (payload) => ({ id: '10', ...payload })),
  find: jest.fn(async () => []),
  findOne: jest.fn(async ({ where }: any) => (where.id === 'missing' ? null : {
    id: where.id,
    code: 'KHO',
    name: 'Kho',
    is_active: true,
  })),
  createQueryBuilder: jest.fn(() => createQueryBuilder()),
});

const createAttendanceRepository = () => ({
  create: jest.fn((payload) => payload),
  save: jest.fn(async (payload) => ({ id: '20', ...payload })),
  findOne: jest.fn(async () => null),
  createQueryBuilder: jest.fn(() => createQueryBuilder()),
});

describe('StaffMemberService', () => {
  let service: StaffMemberService;
  let staffRepository: ReturnType<typeof createStaffRepository>;
  let departmentRepository: ReturnType<typeof createDepartmentRepository>;

  beforeEach(() => {
    staffRepository = createStaffRepository();
    departmentRepository = createDepartmentRepository();
    service = new StaffMemberService(
      staffRepository as any,
      departmentRepository as any,
      createAttendanceRepository() as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  it.each([
    ['', 'https://chamcongeco.huybipttv.workers.dev'],
    ['https://clock.example.test/', 'https://clock.example.test'],
  ])('sends a single-use enrollment ticket to the selected attendance service (%s)', async (url, expected) => {
    const previous = process.env.ATTENDANCE_API_URL;
    process.env.ATTENDANCE_API_URL = url;
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    try {
      const image = { size: 1, buffer: Buffer.from([1]), mimetype: 'image/jpeg' } as Express.Multer.File;
      await service.enroll('1', [image], 'true', { id: '2' } as any);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(expected + '/api/eco/face', expect.objectContaining({
        method: 'POST', redirect: 'error', headers: { 'X-Eco-Ticket': expect.stringMatching(/^[0-9a-f]{64}$/) },
      }));
    } finally {
      request.mockRestore();
      if (previous === undefined) delete process.env.ATTENDANCE_API_URL;
      else process.env.ATTENDANCE_API_URL = previous;
    }
  });

  it('uses approved AI days instead of adding manual hours and retains salary overrides', async () => {
    const staff = { id: '1', hire_date: '2026-11-01', standard_work_days: 26, base_salary: '2600000', overtime_hourly_rate: 50000 };
    const manual = [{ staff_member_id:'1', work_date:'2026-11-01', work_days:1, overtime_hours:2 }];
    const review = { staff_member_id:'1', payroll_month:'2026-11', work_days:'3', overtime_hours:'1.5' };
    const calculate = (changes: any[]) => (service as any).calculatePayrollRow(staff, '2026-11', manual, [], changes, [], [review]);
    expect(calculate([])).toMatchObject({attendance_source:'AI_APPROVED',work_days:3,overtime_hours:1.5,overtime_pay:75000});
    expect(calculate([{...review, official_days_override:0,overtime_hours_override:0}])).toMatchObject({work_days:0,overtime_hours:0});
    expect((await service.list({})).data[0].face_enrolled).toBe(true);
  });

  it('only submits a consented face for active staff with a single-use ECO ticket', async () => {
    const photo = { mimetype: 'image/jpeg', size: 3, buffer: Buffer.from([1, 2, 3]) } as Express.Multer.File;
    const actor = { id: '4', role_mask: 16 } as any;
    const http = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 201 }));
    try {
      await expect(service.enroll('1', [photo], 'false', actor)).rejects.toThrow('đồng ý');
      expect(staffRepository.query).not.toHaveBeenCalled();
      staffRepository.query.mockResolvedValueOnce([]);
      await expect(service.enroll('1', [photo], 'true', actor)).rejects.toThrow('chưa hoạt động');
      expect(http).not.toHaveBeenCalled();
      await expect(service.enroll('1', [photo], 'true', actor)).resolves.toEqual({ face_enrolled: true });
      expect(staffRepository.query).toHaveBeenLastCalledWith(
        expect.stringContaining("employment_status='ACTIVE'"), [expect.any(String), '1', '4'],
      );
      const [url, init] = http.mock.calls[0];
      expect(url).toMatch(/\/api\/eco\/face$/);
      expect(new Headers(init?.headers).get('X-Eco-Ticket')).toBeTruthy();
      expect((init?.body as FormData).get('consent')).toBe('true');
      expect((init?.body as FormData).getAll('image')).toHaveLength(1);
      http.mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Ảnh mờ' }), { status: 422 }));
      await expect(service.enroll('1', [photo], 'true', actor)).rejects.toThrow('Ảnh mờ');
    } finally {
      http.mockRestore();
    }
  });

  it('lists records with paging metadata', async () => {
    await expect(service.list({ page: 1, limit: 20 })).resolves.toMatchObject({ total: 1, page: 1, limit: 20 });
  });

  it('only returns compensation fields to directors', async () => {
    const accountant = await service.list({ page: 1, limit: 20 }, { role_mask: 16 } as any);
    const director = await service.list({ page: 1, limit: 20 }, { role_mask: 64 } as any);

    expect(accountant.data[0]).not.toHaveProperty('base_salary');
    expect(director.data[0]).toHaveProperty('base_salary', '8000000');
  });

  it('creates an employee without a login account', async () => {
    const result = await service.create({
      hub_id: '1',
      full_name: 'Nguyen A',
      department_id: '10',
      position: 'Nhan vien',
      phone: '0900000000',
      base_salary: 8_000_000,
    }, { id: '99', role_mask: 64 } as any);

    expect(departmentRepository.findOne).toHaveBeenCalledWith({ where: { id: '10', is_active: true } });
    expect(staffRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      department: 'Kho',
      password_hash: null,
    }));
    expect(result).not.toHaveProperty('password_hash');
    expect(result.employee_code).toBe('HN023');
    expect(staffRepository.create.mock.calls[0][0]).not.toHaveProperty('employee_code');
  });

  it('previews without taking a number and rejects invalid hubs', async () => {
    await expect(service.nextCode('1')).resolves.toEqual({ employee_code: 'HN023' });
    expect(staffRepository.query).toHaveBeenCalledWith(expect.stringContaining('last_number + 1'), ['1']);
    expect(staffRepository.save).not.toHaveBeenCalled();
    await expect(service.nextCode('')).rejects.toThrow('bưu cục');
    staffRepository.query.mockResolvedValueOnce([]);
    await expect(service.nextCode('3')).rejects.toThrow('bưu cục');
    await expect(service.update('1', { hub_id: null } as any, { role_mask: 16 } as any)).rejects.toThrow('bưu cục');
  });

  it('ignores manual codes and reloads the generated code after a transfer', async () => {
    const user = { role_mask: 16 } as any;
    const edited = await service.update('1', { employee_code: 'MANUAL', hub_id: '2' }, user);
    expect(edited.employee_code).toBe('HCM001');
    const transferred = await service.update('1', { hub_id: '1' }, user);
    expect(transferred.employee_code).toBe('HN023');
  });

  it('updates, finds, and deactivates an employee', async () => {
    await expect(service.update('1', { full_name: 'Updated' }, { id: '99', role_mask: 16 } as any)).resolves.toMatchObject({ id: '1', full_name: 'Updated' });
    await expect(service.findOne('1')).resolves.toMatchObject({ id: '1' });
    await expect(service.remove('1')).resolves.toBeUndefined();
    expect(staffRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({ employment_status: 'INACTIVE' }));
  });

  it('rejects compensation changes from non-directors', async () => {
    await expect(service.update('1', { base_salary: 9_000_000 }, { id: '99', role_mask: 16 } as any))
      .rejects.toThrow('Chỉ Giám đốc');
  });

  it('defaults attendance to one work day only inside the employment period', () => {
    const records = (service as any).attendanceRecordsWithDefaults({
      id: '1',
      hire_date: '2026-08-10',
      termination_date: '2026-08-12',
    }, '2026-08', []);

    expect(records.map((item: any) => [item.work_date, Number(item.work_days)])).toEqual([
      ['2026-08-10', 1],
      ['2026-08-11', 1],
      ['2026-08-12', 1],
    ]);
  });

  it('rounds payroll amounts to whole dong while keeping the existing formula', () => {
    const attendance = Array.from({ length: 31 }, (_, index) => ({
      staff_member_id: '1',
      work_date: `2026-08-${String(index + 1).padStart(2, '0')}`,
      work_days: index < 22 ? '1' : index === 22 ? '0.5' : '0',
      overtime_hours: '0',
    }));
    const row = (service as any).calculatePayrollRow({
      id: '1',
      hire_date: '2026-08-01',
      termination_date: null,
      base_salary: '5310000',
      meal_allowance: '0',
      transport_allowance: '0',
      other_allowance: '0',
      overtime_hourly_rate: '0',
      standard_work_days: '26',
      opening_salary_debt: '0',
    }, '2026-08', attendance, [], []);

    expect(row.base_by_attendance).toBe(4_595_192);
    expect(row.net_salary).toBe(4_595_192);
  });

  it.each(['0', '1000000'])('uses current advance vouchers despite a previously saved amount of %s', (savedAdvance) => {
    const staff = {
      id: '1', hire_date: '2026-10-01', base_salary: '5310000',
      meal_allowance: '3690000', standard_work_days: '26',
    };
    const advances = [
      { staff_member_id: '1', advance_date: '2026-10-15', amount: '2000000' },
      { staff_member_id: '1', advance_date: '2026-10-31', amount: '1900000' },
      { staff_member_id: '2', advance_date: '2026-10-15', amount: '8000000' },
      { staff_member_id: '1', advance_date: '2026-11-01', amount: '5000000' },
    ];
    const adjustments = [{
      staff_member_id: '1', payroll_month: '2026-10', official_days_override: '25',
      insurance_deduction: '557550', advance_override: savedAdvance,
    }];
    const calculate = () => (service as any).calculatePayrollRow(staff, '2026-10', [], advances, adjustments);

    expect(calculate()).toMatchObject({
      gross_salary: 8_653_846, advances_from_vouchers: 3_900_000,
      advance_amount: 3_900_000, net_salary: 4_196_296,
    });
    advances[1].amount = '2900000';
    expect(calculate()).toMatchObject({ advance_amount: 4_900_000, net_salary: 3_196_296 });
  });

  it('preserves a manual advance for a period with no vouchers', () => {
    const row = (service as any).calculatePayrollRow({
      id: '1', hire_date: '2026-10-01', base_salary: '9000000', standard_work_days: '31',
    }, '2026-10', [], [], [{
      staff_member_id: '1', payroll_month: '2026-10', advance_override: '1000000',
    }]);

    expect(row).toMatchObject({ advances_from_vouchers: 0, advance_amount: 1_000_000, net_salary: 8_000_000 });
  });
});
