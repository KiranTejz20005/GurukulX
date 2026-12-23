import { ArgumentsHost, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { GlobalExceptionFilter } from './http-exception.filter';

function run(exception: unknown) {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    setHeader: jest.fn(),
  };
  const req = { method: 'POST', url: '/x?token=secret', id: 'r1' };
  new GlobalExceptionFilter().catch(exception, {
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => req }),
  } as unknown as ArgumentsHost);
  return res;
}
const known = (code: string, message: string) =>
  new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: '5',
  });

describe('GlobalExceptionFilter', () => {
  beforeEach(() =>
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['P2024', 'Timed out fetching a new connection from the connection pool.'],
    [
      'P2028',
      'Transaction API error: Unable to start a transaction in the given time.',
    ],
  ])('%s: a full connection pool is a 503 to retry', (code, message) => {
    const res = run(known(code, message));
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '5');
  });

  it('a transaction that failed half-way is still a 500 without details', () => {
    const res = run(
      known('P2028', 'Transaction API error: Transaction already closed'),
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.setHeader).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Internal server error' }),
    );
  });
});
