import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { authenticateBotRequest, type BotRequest } from '../../bot/bot-auth';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<BotRequest>();
    if (authenticateBotRequest(request)) return true;
    return super.canActivate(context) as Promise<boolean>;
  }
}
