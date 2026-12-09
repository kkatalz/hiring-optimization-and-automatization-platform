import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { BillingService } from './billing.service';
import { Roles } from '../decorators/roles.decorator';
import { UserRole } from '../entities/role.enum';
import { AuthUser } from '../decorators/authUser.dto';
import { UserDto } from '../user/dto/user.dto';
import { SkipThrottle } from '@nestjs/throttler';
import Stripe from 'stripe';
import { STRIPE_CLIENT } from './stripe.provider';

@Controller('billing')
export class BillingController {
  constructor(
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe,
    private readonly billingService: BillingService,
  ) {}

  @Get('me')
  @Roles(UserRole.superAdmin, UserRole.admin, UserRole.recruiter)
  getBilling(@AuthUser() user: UserDto) {
    return this.billingService.getBillingInfo(user);
  }

  @Post('checkout-session')
  @Roles(UserRole.admin)
  createCheckoutSession(@AuthUser() user: UserDto) {
    return this.billingService.createCheckoutSession(user);
  }

  @Post('portal-session')
  @Roles(UserRole.admin)
  createPortalSession(@AuthUser() user: UserDto) {
    return this.billingService.createPortalSession(user);
  }

  @Post('webhook')
  @HttpCode(200)
  @SkipThrottle()
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ) {
    if (!req.rawBody || !signature)
      throw new BadRequestException('Missing body or Stripe-Signature header.');

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        req.rawBody,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET!,
      );
    } catch {
      throw new BadRequestException('Invalid Stripe signature.');
    }

    await this.billingService.handleEvent(event); // if throws -> 500 -> Stripe retries later

    return { received: true };
  }
}
